import tempfile
import unittest
from pathlib import Path

from PIL import Image

from sheet import Strips, expand, variety


class Packing(unittest.TestCase):
    def test_quarters_and_strip_layers(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = Image.new('RGBA', (512, 1024))
            for layer in range(2):
                for slot in range(4):
                    color = (20 + layer * 80 + slot, 0, 0, 255)
                    image.paste(color, ((slot % 2) * 256, layer * 512 + (slot // 2) * 256,
                                        (slot % 2 + 1) * 256, layer * 512 + (slot // 2 + 1) * 256))
            image.save(root / 'models.png')
            strips = Strips(root, {'models': ['models.png']}, 512)
            for layer in range(2):
                for slot in range(4):
                    self.assertEqual(strips.cell('models', layer, slot).getpixel((120, 120))[0], 20 + layer * 80 + slot)

    def test_rotations_are_not_independent_shapes(self):
        rows = expand({'sprites': [{'model': 'one', 'turns': [0, 90]}, {'model': 'two'}]})
        rows = [{**r, 'kind': 'leafy'} for r in rows]
        a = Image.new('RGBA', (8, 8), (0, 0, 0, 0))
        a.paste((255, 255, 255, 255), (1, 1, 4, 7))
        report = variety(rows, [a, a.transpose(Image.Transpose.ROTATE_90), a])
        self.assertEqual(report['representatives'], 2)
        self.assertEqual(report['closest_pairs'][0]['silhouette_iou'], 1)


if __name__ == '__main__':
    unittest.main()
