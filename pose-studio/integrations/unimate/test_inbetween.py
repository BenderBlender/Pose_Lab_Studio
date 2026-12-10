import json
from pathlib import Path
import sys
import unittest
import numpy as np
from scipy.spatial.transform import Rotation as R
sys.path.insert(0, r'M:\Neyrosety\UniMate\repo')
from adapter import build_skeleton, decode_clip
from inbetween import encode_keys, pinned_feature_mask

class KeyframeTests(unittest.TestCase):
    def test_mask_pins_all_hml_copies_of_pelvis_but_leaves_interior_limbs_free(self):
        parents = [-1, 0, 1, 0, 3]
        mask = pinned_feature_mask(parents, 8, 12, 60)
        self.assertTrue(mask[0, :5, :, 0].all())
        self.assertTrue(mask[0, :5, :, -1].all())
        self.assertTrue(mask[0, 0].all())
        self.assertTrue(mask[0, 1, 3:9].all())
        self.assertTrue(mask[0, 3, 3:9].all())
        self.assertFalse(mask[0, 2, :, 1:-1].any())
        self.assertFalse(mask[0, 4, :, 1:-1].any())
        self.assertFalse(mask[0, 5:].any())

    def test_world_space_roundtrip_without_endpoint_override(self):
        request = json.loads((Path(__file__).parents[2] / 'artifacts/inbetween-request.json').read_text())
        for key, angle in zip(request['keyframes'], [130, -155]):
            key['rotations']['pelvis'] = (R.from_euler('y', angle, degrees=True) * R.from_quat(key['rotations']['pelvis'])).as_quat().tolist()
            key['root'][1] += .4
        skeleton, meta = build_skeleton(request['rig'])
        features, origin, heading = encode_keys(request['keyframes'], skeleton, meta)
        result = decode_clip(features, meta, 'test', 10)
        for source, index in zip(request['keyframes'], [0, -1]):
            actual = result['frames'][index]
            np.testing.assert_allclose(heading.apply(actual['root']) + origin, source['root'], atol=1e-6)
            for id, q in actual['rotations'].items():
                restored = R.from_quat(q)
                if id == 'pelvis':
                    restored = heading * restored
                self.assertLess((restored.inv() * R.from_quat(source['rotations'][id])).magnitude(), 1e-6)

if __name__ == '__main__':
    unittest.main()
