import unittest
from analyze import distribution, percentile

class StatisticsTests(unittest.TestCase):
    def test_empty(self):
        self.assertIsNone(distribution([])["p95"])
        self.assertEqual(distribution([])["n"],0)
    def test_nearest_rank(self):
        self.assertEqual(percentile([4,1,3,2],.5),2)
        self.assertEqual(percentile([4,1,3,2],.95),4)

if __name__=="__main__":
    unittest.main()
