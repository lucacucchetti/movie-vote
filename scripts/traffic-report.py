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

ROOT = pathlib.Path(__file__).resolve().parents[1]
GROUPS = json.loads((ROOT / 'multiplayer-session-app/src/usage-events.json').read_text())
EVENTS = [name for group in GROUPS.values() for name in group]
MOBILE = re.compile(r'android|mobile|iphone|ipad|ipod|iemobile', re.I)
BOT = re.compile(r'bot|crawler|spider|headless|curl|wget|python|httpclient|go-http-client', re.I)
UTC = dt.timezone.utc


def timestamp(value):
    parsed = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    return parsed.replace(tzinfo=parsed.tzinfo or UTC).astimezone(UTC)


def summarize(rows, start, end, exclude_minutes=(), history=None):
    status, routes = collections.Counter(), collections.Counter()
    events = {name: 0 for name in EVENTS}
    daily = collections.defaultdict(collections.Counter)
    total = bots = malformed = outside = excluded = 0
    devices = collections.Counter()
    for row in rows:
        try:
            if not isinstance(row, dict): raise ValueError('Not an object')
            at = timestamp(f"{row['date']}T{row['time']}")
            in_window = start <= at < end
            if not in_window:
                outside += 1
                if history is None or at >= end: continue
            path = row['cs-uri-stem']
            agent = row.get('cs(User-Agent)', row.get('cs-user-agent', ''))
            code = str(row['sc-status'])
            method = row.get('cs-method', '')
            if not isinstance(path, str) or not isinstance(agent, str): raise ValueError('Invalid string')
        except (ValueError, TypeError, KeyError):
            malformed += 1
            continue
        agent = unquote(agent)
        is_bot = bool(BOT.search(agent))
        day = at.date().isoformat()
        if history is not None:
            history.setdefault(day, collections.Counter())
        if in_window:
            total += 1
            bots += is_bot
            status[code] += 1
            route = path if path in ('/', '/index.html', '/catalogue.json') else (
                'assets' if path.startswith('/assets/') else 'markers' if path.startswith('/_events/') else 'other'
            )
            routes[route] += 1
        event = path.removeprefix('/_events/')
        if method == 'GET' and path.startswith('/_events/') and event in events and code.startswith('2') and not is_bot:
            if at.replace(second=0, microsecond=0) in exclude_minutes:
                excluded += int(in_window)
                continue
            if history is not None: history[day][event] += 1
            if in_window:
                events[event] += 1
                daily[day][event] += 1
                if event == 'visit': devices['mobile' if MOBILE.search(agent) else 'other'] += 1
    return {'from': start.isoformat(), 'until': end.isoformat(), 'requests': total,
            'obviousBotRequests': bots, 'eventsExcludingObviousBots': events,
            'devices': dict(devices), 'excludedTestEvents': excluded, 'dailyEvents': dict(sorted(daily.items())), 'status': dict(status), 'routes': dict(routes),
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
            source['compressedBytes'] = size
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
    labels = {
        'visit': 'Page loads',
        'room-created': 'Rooms created',
        'room-joined': 'Guests joined',
        'join-attempt': 'Join attempts',
        'first-guest': 'Rooms with a ready guest',
        'lobby-solo-exit': 'Hosts leaving before first guest',
        'lobby-group-exit': 'Groups leaving before voting',
        'session-started': 'Shared rounds started',
        'session-completed': 'Shared rounds completed',
        'session-abandoned': 'Hosts leaving during voting',
        'match-found': 'Rounds with a unanimous match',
        'watch-click': 'Watch clicks',
        'movie-night': 'Successful movie nights',
        'replay-started': 'Repeat rounds',
        'connection-failed': 'Connection failures',
        'guest-disconnected': 'Guest drops while voting',
        'catalog-error': 'Catalog load failures',
        'poster-error': 'Poster failures',
        'link-missing': 'Missing winner links',
        'app-error': 'App errors',
    }
    rows = [(labels[key], e[key]) for key in GROUPS['events']]
    text = ['# Movie Vote usage', '', f"Window: {report['from']} → {report['until']}", '',
            '| Activity | Count |', '| --- | ---: |']
    text += [f'| {name} | {count} |' for name, count in rows]
    text += ['', f"Total HTTP requests: {report['requests']}; obvious bot requests: {report['obviousBotRequests']}.",
             f"Log files read: {report['source']['filesRead']}; latest delivery: {report['source'].get('latestDelivery') or 'not available'}."]
    text += ['', f"Excluded known test events: {report['excludedTestEvents']}.",
             'A successful night requires a unanimous match and a watch click reported to the host within two minutes. Playback is unknown.']
    for category in ('country','service','size','join','match','source'):
        counts = [f"{key}: {e[key]}" for key in GROUPS[category] if e[key]]
        if counts: text += ['', ' · '.join(counts)]
    if not report['requests']:
        text += ['', '**No usable requests in this window. This does not establish zero human use.**']
    if report['malformedRecords']:
        text += ['', f"Warning: {report['malformedRecords']} records could not be read; investigate the log format."]
    text += ['', 'These are event counts, not unique people. Completed shared rounds are evidence of app activity, not proof of human identity. JavaScript-capable bots and self-tests may count; blockers and opt-outs undercount. CloudFront delivery is delayed and best effort.']
    return '\n'.join(text) + '\n'


def within_history(row, floor):
    try:
        return timestamp(f"{row['date']}T{row['time']}") >= floor
    except (ValueError, TypeError, KeyError):
        return True  # Count malformed input in the report.


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('--bucket')
    source.add_argument('--directory', type=pathlib.Path)
    parser.add_argument('--days', type=int, default=7)
    parser.add_argument('--since', help='Optional later start, e.g. the end of release smoke tests')
    parser.add_argument('--baseline', type=pathlib.Path, help='Local start time and confirmed test minutes to omit')
    parser.add_argument('--output', type=pathlib.Path, help='Aggregate JSON with Markdown, offline HTML and daily history alongside it')
    args = parser.parse_args()
    if not 1 <= args.days <= 14: parser.error('--days must be between 1 and 14')
    end = dt.datetime.now(UTC)
    start = end - dt.timedelta(days=args.days)
    baseline = json.loads(args.baseline.read_text()) if args.baseline else {}
    floor = end - dt.timedelta(days=14)
    for value in (args.since,baseline.get('since')):
        if value: floor = max(floor, timestamp(value))
    start = max(start,floor)
    excluded = {timestamp(s).replace(second=0,microsecond=0) for s in baseline.get('excludeMinutes',[])}
    # Revisit recent UTC days for late deliveries. Replace each observed day, never add overlapping runs.
    lookback = max(floor, (end - dt.timedelta(days=13)).replace(hour=0,minute=0,second=0,microsecond=0)) if args.output else start
    lookback = min(lookback,start)
    days = {}
    details = {'filesRead': 0, 'latestDelivery': None, 'kind': 'S3' if args.bucket else 'local fixtures'}
    rows = s3_rows(args.bucket, details, lookback) if args.bucket else local_rows(args.directory, details)
    recent = (row for row in rows if within_history(row,lookback))
    report = summarize(recent, start, end, excluded, days)
    report['source'] = details
    markdown = render(report)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2) + '\n')
        args.output.with_suffix('.md').write_text(markdown)
        from usage_dashboard import save_dashboard
        save_dashboard(args.output, report, days, GROUPS, ROOT, baseline)
    print(markdown)


if __name__ == '__main__':
    main()
