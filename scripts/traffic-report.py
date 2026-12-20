#!/usr/bin/env python3
"""Summarize CloudFront v2 logs as activity counts, never unique people.

Read S3 directly without saving raw paths/user agents locally, or use a local
fixture directory. Boto3 is only needed for --bucket. Reports contain aggregates.
"""
import argparse
import collections
import datetime as dt
import gzip
import io
import json
import pathlib
import re
from urllib.parse import unquote

EVENTS = ('visit', 'room-created', 'room-joined', 'session-started', 'session-completed', 'match-found', 'connection-failed')
BOT = re.compile(r'bot|crawler|spider|headless|curl|wget|python|httpclient|go-http-client', re.I)
UTC = dt.timezone.utc


def timestamp(value):
    parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    return parsed.replace(tzinfo=parsed.tzinfo or UTC).astimezone(UTC)


def summarize(rows, start, end):
    status, routes = collections.Counter(), collections.Counter()
    events = {name: 0 for name in EVENTS}
    daily = collections.defaultdict(collections.Counter)
    total = bots = malformed = outside = 0
    for row in rows:
        try:
            if not isinstance(row, dict): raise ValueError('Not an object')
            at = timestamp(f"{row['date']}T{row['time']}")
            if not start <= at < end:
                outside += 1
                continue
            path = row['cs-uri-stem']
            agent = row.get('cs(User-Agent)', row.get('cs-user-agent', ''))
            code = str(row['sc-status'])
            method = row.get('cs-method', '')
            if not isinstance(path, str) or not isinstance(agent, str): raise ValueError('Invalid string')
        except (ValueError, TypeError, KeyError):
            malformed += 1
            continue
        total += 1
        is_bot = bool(BOT.search(unquote(agent)))
        bots += is_bot
        status[code] += 1
        route = path if path in ('/', '/index.html', '/catalogue.json') else ('assets' if path.startswith('/assets/') else 'other')
        routes[route] += 1
        event = path.removeprefix('/_events/')
        if method == 'GET' and path.startswith('/_events/') and event in events and code.startswith('2') and not is_bot:
            events[event] += 1
            daily[at.date().isoformat()][event] += 1
    return {'from': start.isoformat(), 'until': end.isoformat(), 'requests': total,
            'obviousBotRequests': bots, 'eventsExcludingObviousBots': events,
            'dailyEvents': dict(sorted(daily.items())), 'status': dict(status), 'routes': dict(routes),
            'malformedRecords': malformed, 'outsideWindowRecords': outside}


def decode(stream):
    # CloudFront JSON output is newline-delimited. Ignore malformed lines without
    # echoing raw data, which could include personal information in request paths.
    for line in stream:
        try:
            item = json.loads(line)
            if isinstance(item, dict) and isinstance(item.get('Records'), list):
                yield from item['Records']
            else:
                yield item
        except (ValueError, TypeError):
            yield None


def local_rows(root, source):
    for p in sorted(root.rglob('*')):
        if not p.is_file(): continue
        source['filesRead'] += 1
        opener = gzip.open if p.suffix == '.gz' else open
        with opener(p, 'rt') as stream:
            yield from decode(stream)


def s3_rows(bucket, source, start):
    import boto3
    s3 = boto3.client('s3', region_name='eu-west-2')
    scanned = size = 0
    for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix='AWSLogs/'):
        for obj in page.get('Contents', []):
            scanned += 1
            if scanned > 5000:
                raise RuntimeError('More than 5,000 log files; narrow the storage/reporting window before continuing')
            if obj['Size'] == 0: continue  # AWS delivery permission-check marker
            modified = obj['LastModified'].astimezone(UTC)
            source['latestDelivery'] = max(source.get('latestDelivery') or '', modified.isoformat())
            if modified < start: continue
            size += obj['Size']
            if size > 100 * 1024 * 1024:
                raise RuntimeError('Report exceeds 100 MB of compressed logs; inspect traffic volume before continuing')
            source['filesRead'] += 1
            response = s3.get_object(Bucket=bucket, Key=obj['Key'])
            body = response['Body']
            try:
                raw = gzip.GzipFile(fileobj=body) if obj['Key'].endswith('.gz') else body
                with io.TextIOWrapper(raw, encoding='utf-8') as stream:
                    yield from decode(stream)
            finally:
                body.close()


def render(report):
    e = report['eventsExcludingObviousBots']
    rows = [('Page-load events', e['visit']), ('Rooms created', e['room-created']),
            ('Guests joined', e['room-joined']), ('Shared rounds started', e['session-started']),
            ('Shared rounds completed', e['session-completed']), ('Rounds with a unanimous match', e['match-found']),
            ('Connection failures', e['connection-failed'])]
    text = ['# Movie Vote usage', '', f"Window: {report['from']} → {report['until']}", '',
            '| Activity | Count |', '| --- | ---: |']
    text += [f'| {name} | {count} |' for name, count in rows]
    text += ['', f"Total HTTP requests: {report['requests']}; obvious bot requests: {report['obviousBotRequests']}.",
             f"Log files read: {report['source']['filesRead']}; latest delivery: {report['source'].get('latestDelivery') or 'not available'}."]
    if not report['source']['filesRead']:
        text += ['', '**No log files available for this window. This does not establish zero human use.**']
    if report['malformedRecords']:
        text += ['', f"Warning: {report['malformedRecords']} records could not be read; investigate the log format."]
    text += ['', 'These are event counts, not unique people. Completed shared rounds are evidence of app activity, not proof of human identity. JavaScript-capable bots and self-tests may count; blockers and opt-outs undercount. CloudFront delivery is delayed and best effort.']
    return '\n'.join(text) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--bucket')
    source.add_argument('--directory', type=pathlib.Path)
    parser.add_argument('--days', type=int, default=7)
    parser.add_argument('--since', help='Optional later start, e.g. the end of release smoke tests')
    parser.add_argument('--output', type=pathlib.Path, help='Aggregate JSON; a sibling Markdown report is also written')
    args = parser.parse_args()
    if not 1 <= args.days <= 14: parser.error('--days must be between 1 and 14')
    end = dt.datetime.now(UTC)
    start = end - dt.timedelta(days=args.days)
    if args.since: start = max(start, timestamp(args.since))
    details = {'filesRead': 0, 'latestDelivery': None, 'kind': 'S3' if args.bucket else 'local fixtures'}
    rows = s3_rows(args.bucket, details, start) if args.bucket else local_rows(args.directory, details)
    report = summarize(rows, start, end)
    report['source'] = details
    markdown = render(report)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2) + '\n')
        args.output.with_suffix('.md').write_text(markdown)
    print(markdown)


if __name__ == '__main__':
    main()
