import json
from pathlib import Path
import sys
import unittest
import numpy as np
from scipy.spatial.transform import Rotation as R
sys.path.insert(0, r'M:\Neyrosety\UniMate\repo')
from adapter import build_skeleton, decode_clip
from unimate.utils.motion_utils import compute_unimate_motion_feats, fk_global_positions
from Quaternions import Quaternions

class AdapterTests(unittest.TestCase):
    def test_joint_frames_and_scale_round_trip(self):
        request = json.loads((Path(__file__).parents[2] / 'artifacts/unimate-request.json').read_text())
        cond, meta = build_skeleton(request['rig'])
        parents = meta['parents']
        rotations = R.random(2 * len(parents), random_state=17).as_quat().reshape(2, len(parents), 4)
        quat = Quaternions(rotations[:, :, [3, 0, 1, 2]])
        root = np.repeat(cond['tpos_first_frame'][0][None], 2, axis=0)
        positions = fk_global_positions(quat, parents, cond['offsets'], root)
        feats = compute_unimate_motion_feats(positions, quat, parents, Quaternions(np.tile([1., 0., 0., 0.], (2, 1))))
        clip = decode_clip(feats, meta, 'round trip', 17)
        # Compare actual rigid-body FK anchors with official UniMate FK.
        for t, frame in enumerate(clip['frames']):
            centers, world = [], []
            for i, joint in enumerate(request['rig']['joints']):
                local = R.from_quat(frame['rotations'][joint['id']])
                p = parents[i]
                q = world[p] * local if p >= 0 else local
                a = centers[p] + world[p].apply(np.array(joint['anchor']) - request['rig']['joints'][p]['restPosition']) if p >= 0 else np.array(frame['root'])
                expected = positions[t, i] / meta['scale'] + [0, meta['floor'], 0]
                np.testing.assert_allclose(a, expected, atol=1e-6)
                centers.append(a + q.apply(np.array(joint['restPosition']) - joint['anchor']) if p >= 0 else a)
                world.append(q)

if __name__ == '__main__':
    unittest.main()
