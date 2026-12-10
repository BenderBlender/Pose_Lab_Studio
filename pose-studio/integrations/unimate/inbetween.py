"""Pose Lab key poses -> pinned UniMate features -> world-space transition.

Uses the upstream replacement sampler. Root trajectory is prescribed between
the key positions; interior joint motion is generated, not interpolated.
"""
import copy
import numpy as np
from scipy.spatial.transform import Rotation as R, Slerp
from adapter import decode_clip


def pinned_feature_mask(parents, max_joints, feature_len, length):
    mask = np.zeros((1, max_joints, feature_len, length), dtype=bool)
    mask[:, :len(parents), :, [0, -1]] = True
    mask[:, 0] = True
    # HML stores the actual pelvis rotation in every direct child's slot.
    # Slot zero alone constrains facing/trajectory, not body orientation.
    for i, parent in enumerate(parents):
        if parent == 0:
            mask[:, i, 3:9] = True
    return mask


def encode_keys(keys, skeleton, meta, length=60):
    from Quaternions import Quaternions
    from unimate.utils.motion_utils import compute_unimate_motion_feats, fk_global_positions
    a, b = keys
    first = R.from_quat(a['rotations']['pelvis']).apply([0, 0, 1])
    heading = R.from_euler('y', np.arctan2(first[0], first[2]))
    origin = np.array([a['root'][0], 0., a['root'][2]])
    # Features drop the final frame when computing velocities: duplicate the end.
    u = np.minimum(np.arange(length + 1) / (length - 1), 1.)
    root = np.array(a['root'])[None] * (1-u[:, None]) + np.array(b['root'])[None] * u[:, None]
    root = heading.inv().apply(root-origin)
    root[:, 1] -= meta['floor']
    root *= meta['scale']
    rest = [R.from_quat(q) for q in meta['rest']]
    local = np.tile([0., 0., 0., 1.], (length+1, len(meta['ids']), 1))
    for i, j in enumerate(meta['rig']['joints']):
        q = Slerp([0, 1], R.from_quat([a['rotations'][j['id']], b['rotations'][j['id']]]))(u)
        p = meta['parents'][i]
        q = rest[p] * q * rest[i].inv() if p >= 0 else heading.inv() * q * rest[i].inv()
        local[:, i] = q.as_quat()
    forward = R.from_quat(local[:, 0]).apply(np.tile([0, 0, 1.], (length+1, 1)))
    yaw = np.unwrap(np.arctan2(forward[:, 0], forward[:, 2]))
    facing = R.from_euler('y', -yaw).as_quat()[:, [3, 0, 1, 2]]
    quat = Quaternions(local[:, :, [3, 0, 1, 2]])
    positions = fk_global_positions(quat, meta['parents'], skeleton['offsets'], root)
    features = compute_unimate_motion_feats(positions, quat, meta['parents'], Quaternions(facing))
    return features, origin, heading


def restore_world(features, keys, meta, prompt, seed, origin, heading):
    clip = decode_clip(features, meta, prompt, seed)
    duration = keys[1]['time']
    for i, frame in enumerate(clip['frames']):
        frame['time'] = duration * i / (len(clip['frames'])-1)
        frame['root'] = (heading.apply(frame['root']) + origin).tolist()
        frame['rotations']['pelvis'] = (heading * R.from_quat(frame['rotations']['pelvis'])).as_quat().tolist()
    # Suppress floating-point roundoff at the exact authoring keys.
    for index, key in [(0, keys[0]), (-1, keys[1])]:
        clip['frames'][index] = {k: copy.deepcopy(key[k]) for k in ['time', 'root', 'rotations']}
    clip['name'] = 'UniMate · переход между позами'
    clip['source'].update(mode='inbetween', pinnedFrames=[0, len(features)-1],
                          rootPath='linear between authored keys', retimedDuration=duration)
    return clip


def generate_inbetween(request, skeleton, meta, cond_path, model_dir):
    import torch
    from accelerate.utils import set_seed
    from unimate.inference.sample import (InferenceArgs, MainConfig, _resolve_exp_paths,
        _resolve_stats_path, _prepare_cases, _load_checkpoint, _build_diffusion, create_model)
    from unimate.dataset.conditioning import create_sample_condition
    from unimate.inference.generate import generate_samples
    set_seed(request['seed'])
    config = MainConfig.from_json(str(model_dir / 'config.json'))
    device = torch.device(config.sampling.device)
    args = InferenceArgs(exp_dir=str(model_dir), asset=(str(cond_path),),
                         prompt=(request['prompt'],), cfg_scale=request['guidance'], batch_size=1)
    dataset, cases, _ = _prepare_cases(args, config, request['guidance'], _resolve_stats_path(str(model_dir)), device)
    _, cond = create_sample_condition(config=config, data=dataset,
        test_case_captions=[(ot, text, emb) for _, ot, text, emb, _ in cases])
    cond = {k: v.to(device) if torch.is_tensor(v) else v for k, v in cond.items()}
    length = config.dataset.max_motion_length
    features, origin, heading = encode_keys(request['keyframes'], skeleton, meta, length)
    joints = len(meta['ids'])
    mean = cond['mean'][0, :joints].cpu().numpy()
    std = cond['std'][0, :joints].cpu().numpy()
    if np.any(std <= 0):
        raise ValueError('Некорректная нормализация UniMate')
    shape = (1, config.dataset.max_joints, config.dataset.feature_len, length)
    known = torch.zeros(shape, device=device)
    known[0, :joints] = torch.from_numpy(((features-mean)/std).transpose(1, 2, 0)).to(device).float()
    mask = torch.from_numpy(pinned_feature_mask(meta['parents'], config.dataset.max_joints,
        config.dataset.feature_len, length)).to(device)
    model = create_model(dataset_config=config.dataset, model_config=config.model)
    _, checkpoint = _resolve_exp_paths(str(model_dir), args.model_path or config.sampling.model_path)
    _load_checkpoint(model, checkpoint, config)
    model.to(device).eval()
    diffusion, sampler = _build_diffusion(config)
    print('POSE_PHASE Построение движения между закреплёнными позами', flush=True)
    with torch.inference_mode():
        result = generate_samples(model=model, cond=cond, motion_shape=shape,
            diff_model=config.training.diff_model, diffusion=diffusion, gen_diffusion=sampler,
            device=device, cfg_scale=request['guidance'], x1_known=known, keep_mask=mask)
        result = torch.where(mask, known, result)
    raw = result[0, :joints].permute(2, 0, 1).cpu().numpy() * std + mean
    np.save(cond_path.parent / 'inbetween-features.npy', raw)
    return restore_world(raw, request['keyframes'], meta, request['prompt'], request['seed'], origin, heading)
