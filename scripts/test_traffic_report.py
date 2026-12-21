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

    def test_private_groups_and_test_window(self):
        start=traffic.timestamp('2026-12-21T00:00:00Z')
        history={}
        rows=[self.row('/_events/country-GB'), self.row('/_events/country-private'),
              self.row('/_events/watch-click',time='12:01:11'),
              self.row('/_events/visit', **{'cs(User-Agent)':'Mobile/Private'}),
              self.row('/_events/movie-night',date='2026-12-21')]
        result=traffic.summarize(rows,start,start+dt.timedelta(days=1),{traffic.timestamp('2026-12-20T12:01:00Z')},history)
        self.assertEqual(history['2026-12-20']['country-GB'],1)
        self.assertNotIn('watch-click',history['2026-12-20'])
        self.assertEqual(result['eventsExcludingObviousBots']['movie-night'],1)
        self.assertNotIn('private',str(history).lower())
        self.assertNotIn('private',str(result).lower())

    def test_report_labels_and_billable_request_estimate(self):
        result = self.report([self.row('/_events/movie-night'), self.row('/_events/visit', **{'cs(User-Agent)':'bot'})])
        result['source'] = {'filesRead': 1}
        self.assertEqual(result['routes']['markers'], 2)
        self.assertIn('| Successful movie nights | 1 |', traffic.render(result))
        self.assertIn('| Page loads | 0 |', traffic.render(result))

    def test_history_is_idempotent_and_corrects_delayed_delivery(self):
        from usage_dashboard import save_dashboard, load
        import tempfile
        with tempfile.TemporaryDirectory() as folder:
            root=pathlib.Path(folder)
            result=self.report([self.row()])
            result['source']={'filesRead':1}
            for count in [1,1,2]:
                save_dashboard(root/'report.json',result,{'2026-12-20':{'visit':count}},traffic.GROUPS,root,{})
                days=load(root/'usage-history/daily.json',{})
                self.assertEqual(days['2026-12-20']['visit'],count)

if __name__=='__main__': unittest.main()
