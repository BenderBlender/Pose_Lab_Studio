"""Pose Lab rigid body anchors <-> UniMate canonical joint skeleton.

The model rotates parent bones using child slots. Always use its official
HML decoder; reading each joint's 6D rotation directly produces wrong limbs.
"""
import numpy as np
from scipy.spatial.transform import Rotation as R

LABELS = {'pelvis': 'Hips', 'spine': 'Spine', 'chest': 'Chest', 'head': 'Head'}
for side, name in [('L', 'Left'), ('R', 'Right')]:
    for part, label in [('upperArm', 'Upper Arm'), ('forearm', 'Forearm'),
                        ('hand', 'Hand'), ('thigh', 'Thigh'), ('shin', 'Shin'), ('foot', 'Foot')]:
        LABELS[part + side] = f'{name} {label}'

def build_skeleton(rig):
    from unimate.utils.topology_utils import (compute_edge_relations_and_distances,
        compute_joint_depths, compute_edge_indexs, compute_laplacian_eigenvectors)
    joints = rig['joints']
    if set(j['id'] for j in joints) != set(LABELS):
        raise ValueError('Пробный адаптер поддерживает пока только человекоподобных персонажей.')
    ids = [j['id'] for j in joints]
    parents, anchors, centers, rest = [], [], [], []
    size = np.linalg.norm(np.array(next(j for j in joints if j['id'] == 'head')['restPosition']) - joints[0]['restPosition']) / .735
    for j in joints:
        p = ids.index(j['parent']) if j['parent'] else -1
        if p >= len(rest):
            raise ValueError('Скелет должен перечислять родителей раньше потомков.')
        parents.append(p)
        local = R.from_euler('z', -90 if j['id'] == 'upperArmL' else 90 if j['id'] == 'upperArmR' else 0, degrees=True)
        q = rest[p] * local if p >= 0 else local
        anchor = (centers[p] + rest[p].apply(np.array(j['anchor']) - joints[p]['restPosition'])
                  if p >= 0 else np.array(j['restPosition'], dtype=float))
        center = anchor + q.apply(np.array(j['restPosition']) - j['anchor']) if p >= 0 else anchor.copy()
        anchors.append(anchor)
        centers.append(center)
        rest.append(q)
    # End joints make head, wrists and feet rotations observable to the model.
    for id, delta in [('head', [0, .14, 0]), ('handL', [0, -.08, 0]),
                      ('handR', [0, -.08, 0]), ('footL', [0, -.055, .13]), ('footR', [0, -.055, .13])]:
        p = ids.index(id)
        ids.append(id + '_tip')
        parents.append(p)
        anchors.append(centers[p] + rest[p].apply(np.array(delta) * size))
        rest.append(rest[p])
    positions = np.array(anchors)
    offsets = positions.copy()
    for i, p in enumerate(parents):
        if p >= 0:
            offsets[i] -= positions[p]
    # Training uses geodesic leaf-to-leaf diameter 2, not height 2.
    adjacency = [[] for _ in parents]
    for i, p in enumerate(parents):
        if p >= 0:
            length = float(np.linalg.norm(offsets[i]))
            adjacency[i].append((p, length))
            adjacency[p].append((i, length))
    def distances(start):
        found = {start: 0.}
        queue = [start]
        for v in queue:
            for other, length in adjacency[v]:
                if other not in found:
                    found[other] = found[v] + length
                    queue.append(other)
        return found
    from_root = distances(0)
    extreme = max(from_root, key=from_root.get)
    scale = 2. / max(distances(extreme).values())
    floor = float(positions[:, 1].min())
    positions[:, [0, 2]] -= positions[0, [0, 2]]
    positions[:, 1] -= floor
    positions *= scale
    offsets = positions.copy()
    for i, p in enumerate(parents):
        if p >= 0:
            offsets[i] -= positions[p]
    relations, dists = compute_edge_relations_and_distances(parents)
    spectral, _ = compute_laplacian_eigenvectors(parents, max_freqs=8)
    identity = np.tile([1., 0., 0., 0.], (len(ids), 1))
    cond = dict(object_type='poselab_human', parents=parents, offsets=offsets,
        tpos_offsets=offsets, joint_names=ids,
        clean_joint_names=[LABELS.get(id, LABELS.get(id.replace('_tip', ''), id) + ' End') for id in ids],
        tpos_first_frame=positions, tpos_local_rotations=identity,
        tpos_global_rotations=identity, joint_relations=relations,
        joint_graph_dists=dists, joint_depths=compute_joint_depths(parents),
        edge_indexs=compute_edge_indexs(parents), spectral_feats=spectral,
        scale_factor=scale, ground_height=0., ground_height_mode='tpos')
    return cond, dict(ids=ids, parents=parents, rest=[r.as_quat().tolist() for r in rest],
                      scale=scale, floor=floor, rig=rig)

def decode_clip(features, meta, prompt, seed):
    from unimate.utils.motion_utils import hml_rotations_to_bvh_quaternions, recover_unimate_root_quat_and_pos
    if features.shape[1:] != (len(meta['ids']), 12) or not np.isfinite(features).all():
        raise ValueError('UniMate вернул некорректные кадры')
    wxyz = hml_rotations_to_bvh_quaternions(features[:, :, 3:9], meta['parents']).qs
    _, root = recover_unimate_root_quat_and_pos(features[:, 0])
    root = root / meta['scale']
    root[:, 1] += meta['floor']
    rest = [R.from_quat(q) for q in meta['rest']]
    frames = []
    for t in range(len(features)):
        rotations = {}
        for i, joint in enumerate(meta['rig']['joints']):
            q = R.from_quat(wxyz[t, i, [1, 2, 3, 0]])
            p = meta['parents'][i]
            q = (rest[p].inv() * q * rest[i]) if p >= 0 else q * rest[i]
            rotations[joint['id']] = q.as_quat().tolist()
        frames.append(dict(time=t / 30., root=root[t].tolist(), rotations=rotations))
    if np.abs(root).max() > 100:
        raise ValueError('Траектория вышла за допустимые границы сцены')
    return dict(format='pose-lab-motion', version=1, rig=meta['rig']['id'], units='metres',
                upAxis='Y', name=('UniMate · ' + prompt)[:200], frames=frames,
                source=dict(provider='UniMate', checkpoint='150000', seed=seed, prompt=prompt, fps=30, experimental=True))
