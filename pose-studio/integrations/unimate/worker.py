"""One isolated GPU job; invoked with argument arrays, never a shell command."""
import json
import os
from pathlib import Path
import sys

ROOT = Path(os.environ.get('POSE_UNIMATE_HOME', r'M:\Neyrosety\UniMate')).resolve()
os.environ.setdefault('HF_HOME', str(ROOT / 'cache' / 'huggingface'))
os.environ.setdefault('MPLBACKEND', 'Agg')
sys.path.insert(0, str(ROOT / 'repo'))
os.chdir(ROOT / 'repo')

def main():
    import numpy as np
    import torch
    torch.set_num_threads(4)
    if not torch.cuda.is_available():
        raise RuntimeError('UniMate не видит CUDA. Проверь установку драйвера и PyTorch.')
    from adapter import build_skeleton, decode_clip
    request_path = Path(sys.argv[1]).resolve()
    request = json.loads(request_path.read_text(encoding='utf-8'))
    job_dir = request_path.parent
    print('POSE_PHASE Подготовка скелета и текста', flush=True)
    cond, meta = build_skeleton(request['rig'])
    cond_path = job_dir / 'cond.npy'
    np.save(cond_path, {'poselab_human': cond})
    (job_dir / 'mapping.json').write_text(json.dumps(meta), encoding='utf-8')
    from unimate.inference.sample import main as sample, InferenceArgs
    print('POSE_PHASE Загрузка модели и генерация на GPU', flush=True)
    if request.get('mode') == 'inbetween':
        from inbetween import generate_inbetween
        clip = generate_inbetween(request, cond, meta, cond_path, ROOT / 'repo' / 'outputs' / 'unimate_uniml3d_f60_v3')
    else:
        sample(InferenceArgs(exp_dir=str(ROOT / 'repo' / 'outputs' / 'unimate_uniml3d_f60_v3'),
            asset=(str(cond_path),), prompt=(request['prompt'],), seed=request['seed'],
            cfg_scale=request['guidance'], output_dir=str(job_dir / 'output'),
            batch_size=1, num_repetitions=1, only_save_motion=True))
        print('POSE_PHASE Перенос движения на манекен', flush=True)
        files = list((job_dir / 'output' / 'motions').glob('*.npy'))
        if len(files) != 1:
            raise RuntimeError('Ожидался один результат UniMate')
        clip = decode_clip(np.load(files[0], allow_pickle=False), meta, request['prompt'], request['seed'])
    (job_dir / 'clip.json').write_text(json.dumps(clip, ensure_ascii=False, allow_nan=False), encoding='utf-8')
    print('POSE_PHASE Готово', flush=True)

if __name__ == '__main__':
    main()
