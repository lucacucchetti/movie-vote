import datetime as dt
import importlib.util
import pathlib
import unittest

spec = importlib.util.spec_from_file_location('traffic', pathlib.Path(__file__).with_name('traffic-report.py'))
traffic = importlib.util.module_from_spec(spec)
spec.loader.exec_module(traffic)

class UsageTests(unittest.TestCase):
    def row(self, path='/_events/session-completed', **changes):
        return {'date':'2026-12-20','time':'12:00:00','cs-method':'GET','cs-uri-stem':path,
                'sc-status':200,'cs(User-Agent)':'Mozilla/5.0',**changes}

    def report(self, rows):
        return traffic.summarize(rows, traffic.timestamp('2026-12-20T00:00:00Z'), traffic.timestamp('2026-12-21T00:00:00Z'))

    def test_counts_events_but_not_failed_requests_bots_or_arbitrary_paths(self):
        result = self.report([self.row(),self.row(**{'sc-status':404}),self.row(**{'cs(User-Agent)':'Googlebot'}),
                              self.row('/_events/session-completed?name=private'),self.row(**{'cs-method':'HEAD'})])
        self.assertEqual(result['eventsExcludingObviousBots']['session-completed'], 1)
        self.assertEqual(result['obviousBotRequests'], 1)
        self.assertNotIn('private', str(result))

    def test_date_window_and_malformed_records(self):
        result = self.report([self.row(date='2026-12-19'),self.row(time='bad'),None,self.row('/_events/room-created')])
        self.assertEqual(result['outsideWindowRecords'], 1)
        self.assertEqual(result['malformedRecords'], 2)
        self.assertEqual(result['dailyEvents']['2026-12-20']['room-created'], 1)

    def test_no_logs_does_not_claim_no_people(self):
        result=self.report([])
        result['source']={'filesRead':0,'latestDelivery':None}
        self.assertIn('does not establish zero human use', traffic.render(result))

if __name__=='__main__': unittest.main()
