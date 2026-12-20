#!/usr/bin/env python3
"""Summarize downloaded CloudFront v2 JSON logs; counts are requests, not people."""
import collections, gzip, json, pathlib, re, sys
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '.private/access-logs')
status, routes, events = collections.Counter(), collections.Counter(), collections.Counter()
bots = total = malformed = 0
for p in root.rglob('*'):
    if not p.is_file(): continue
    opener = gzip.open if p.suffix == '.gz' else open
    with opener(p, 'rt') as stream:
        for line in stream:
            try: row = json.loads(line)
            except (ValueError, TypeError): malformed += 1; continue
            total += 1
            path = row.get('cs-uri-stem', '')
            code = str(row.get('sc-status', ''))
            agent = row.get('cs(User-Agent)', row.get('cs-user-agent', ''))
            is_bot = bool(re.search(r'bot|crawler|spider|headless|curl|wget|python', agent, re.I))
            bots += is_bot
            status[code] += 1
            # Do not print arbitrary request paths, which may contain personal data.
            route = path if path in ('/', '/index.html', '/catalogue.json') else ('assets' if path.startswith('/assets/') else 'other')
            routes[route] += 1
            event = path.removeprefix('/_events/')
            if path.startswith('/_events/') and event in {'visit','room-created','room-joined','session-started','session-completed','match-found','connection-failed'} and code.startswith('2') and not is_bot:
                events[event] += 1
print(json.dumps({'requests': total, 'obvious_bot_requests': bots, 'status': status, 'routes': routes, 'non_obvious_bot_events': events, 'malformed_lines': malformed}, indent=2))
print('No unique-user estimate. Bots can run JavaScript; blockers and opt-outs cause undercounting. Guest and host events are separate requests.')
