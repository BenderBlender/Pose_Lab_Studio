"""Download only the released inference checkpoint, with pinned revision/hash."""
from pathlib import Path
import hashlib
import urllib.request

ROOT = Path(r'M:\Neyrosety\UniMate')
REVISION = '174fc755ec248d0c98f27759b7a95648e7f05905'
MODEL = 'unimate_uniml3d_f60_v3'
FILES = {
    'config.json': None,
    'dataset_stats.npy': '0ff2b9ef3ea9a15b024ab0670e55f659478251501e5596f9011d5bca4cf67773',
    'checkpoints/checkpoint_step_150000.pt': 'f991ddd87262c251f4681d18297a6163ab4f139daa28c86d5ef0a66771df7bc6',
}
def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        while chunk := source.read(4 * 1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()

for name, expected in FILES.items():
    target = ROOT / 'repo' / 'outputs' / MODEL / name
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and (not expected or sha256(target) == expected):
        print('Already present:', name, flush=True)
        continue
    temp = target.with_suffix(target.suffix + '.partial')
    url = f'https://huggingface.co/Linzhan/UniMate/resolve/{REVISION}/{MODEL}/{name}'
    print('Downloading:', name, flush=True)
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=90) as response, temp.open('wb') as out:
        size = 0
        mark = 0
        while chunk := response.read(4 * 1024 * 1024):
            out.write(chunk)
            digest.update(chunk)
            size += len(chunk)
            if size // (100 * 1024 * 1024) > mark:
                mark = size // (100 * 1024 * 1024)
                print(f'{size // (1024 * 1024)} MiB', flush=True)
    if expected and digest.hexdigest() != expected:
        raise RuntimeError(f'Checksum mismatch: {name}')
    temp.replace(target)
    print('Verified:', name, digest.hexdigest(), flush=True)
