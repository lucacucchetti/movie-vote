"""Render only aggregate counts. The dashboard lives alongside the private JSON report."""
import collections
import datetime as dt
from html import escape
import json
from pathlib import Path
from string import Template


def load(path, default):
    return json.loads(path.read_text()) if path.is_file() else default


def week_totals(days):
    totals = collections.defaultdict(collections.Counter)
    for day, events in days.items():
        date = dt.date.fromisoformat(day)
        monday = date - dt.timedelta(days=date.weekday())
        totals[monday.isoformat()].update(events)
    return sorted(totals.items(), reverse=True)[:12]


def save_dashboard(output, report, days, groups, root, baseline):
    archive = output.parent / 'usage-history'
    archive.mkdir(exist_ok=True, mode=0o700)
    daily = archive / 'daily.json'
    history = load(daily, {})
    history.update(days)
    daily.write_text(json.dumps(history, sort_keys=True, indent=2))
    (archive / (report['until'][:10]+'.json')).write_text(json.dumps(report,indent=2))
    e = report['eventsExcludingObviousBots']
    source = report['source']
    have_data = bool(report['requests'])
    now = dt.datetime.fromisoformat(report['until'])
    catalog = load(root/'multiplayer-session-app/public/catalogue.json', {})
    countries = {r['code']:r['name'] for r in catalog.get('regions', [])}
    usage = load(root/'.private/movie-night-requests.json', [])
    rolling = sum(t > (now.timestamp()-32*86400)*1000 for t in usage)
    names = {'netflix':'Netflix','apple':'Apple TV','disney':'Disney+','prime':'Prime Video',
             'pair':'2 people','small':'3–4 people','large':'5–12 people',
             'under30':'Under 30s','under90':'30–89s','longer':'90s or more',
             'invite':'Invitation','direct':'Direct / unknown','search':'Search',
             'external':'Other site','social':'Social'}
    def value(n):
        return f'{n:,}' if have_data else '—'
    def metric(label, n):
        return f'<div><b>{value(n)}</b>{escape(label)}</div>'
    def row(label, n):
        return f'<li><span>{escape(label)}</span><strong>{value(n)}</strong></li>'
    def panel(title, items):
        return '<section><h2>'+escape(title)+'</h2><ul>'+''.join(row(*item) for item in items)+'</ul></section>'
    def group(title, key):
        values=[]
        for name in groups[key]:
            suffix = name.split('-',1)[1]
            if e[name]:
                values.append((countries.get(suffix,names.get(suffix,suffix)),e[name]))
        if not values:
            return f'<section><h2>{escape(title)}</h2><p>No observations yet</p></section>'
        return panel(title, sorted(values,key=lambda item:-item[1]))
    def stamp(s):
        return dt.datetime.fromisoformat(s).strftime('%d %b %Y, %H:%M') if s else 'pending'
    attempts = e['join-attempt']
    rate = f"{100*e['room-joined']/attempts:.0f}%" if attempts and e['room-joined']<=attempts else '—'
    kpis = ''.join(metric(label,e[key]) for label,key in [
        ('Successful nights','movie-night'),('Rooms','room-created'),('Completed rounds','session-completed'),
        ('Matches','match-found'),('Watch clicks','watch-click')])
    tables = panel('From visit to vote', [
        ('Page loads',e['visit']),('Rooms with a guest',e['first-guest']),('Guests joined',e['room-joined']),
        ('Voting started',e['session-started']),('Started another round',e['replay-started'])])
    tables += panel('Host exits', [('Before first guest',e['lobby-solo-exit']),('Group in lobby',e['lobby-group-exit']),
        ('During voting',e['session-abandoned'])])
    tables += panel('Connections', [('Join attempts',attempts),('Reported failures',e['connection-failed']),
        ('Guest drops during voting',e['guest-disconnected'])]).replace('</section>',f'<p>Guest joins / attempts · {rate}</p></section>')
    tables += group('Room size','size')+group('First guest ready','join')+group('Time to show a match','match')
    tables += group('Selected services','service')+group('Visit source','source')
    tables += panel('Page loads by device', [('Mobile / tablet',report['devices'].get('mobile',0)),('Other',report['devices'].get('other',0))])
    tables += group('Selected countries','country')
    tables += panel('Issues by page', [('Catalog unavailable',e['catalog-error']),('Poster failed',e['poster-error']),
        ('No winner link',e['link-missing']),('App error',e['app-error'])])
    tables += panel('Request volume', [('HTTP requests',report['requests']),('Obvious bots',report['obviousBotRequests']),
        ('App events',sum(e.values())),('Excluded test events', report['excludedTestEvents'])])
    weekly = ''
    for monday, counts in week_totals(history):
        weekly += '<tr><td>'+monday+'</td>'+''.join(f'<td>{counts[key]}</td>' for key in
            ['visit','room-created','session-completed','match-found','watch-click','movie-night'])+'</tr>'
    if not weekly:
        weekly='<tr><td colspan="7">No delivered history yet</td></tr>'
    # London S3 Standard list rates. Model one origin GET per marker and one PUT per log file.
    files = source['filesRead']
    gb = source.get('compressedBytes',0)/1e9
    cost = (files+1)*0.0000053 + (files+report['routes'].get('markers',0))*0.00000042 + gb*0.024*14/30
    warnings=[]
    if not have_data: warnings.append('No usable requests in this window. Activity is unknown.')
    if report['malformedRecords']: warnings.append('Unreadable log records. Check delivery format.')
    if rolling+300>950: warnings.append('Less than one full refresh in the current local budget. Check before refreshing.')
    if cost>0.05: warnings.append('Estimated log and event request costs exceed five US cents for this report.')
    if catalog and (now-dt.datetime.fromisoformat(catalog['generatedAt'].replace('Z','+00:00'))).days>14:
        warnings.append('Local catalog is older than two weeks.')
    note = ' '.join(warnings)
    if baseline.get('metricsSince'): note += ' Expanded metrics began '+stamp(baseline['metricsSince'])+' UTC.'
    page = Path(__file__).with_name('usage-dashboard.html').read_text()
    html = Template(page).substitute(
        period=stamp(report['from'])+' – '+stamp(report['until'])+' UTC',note=escape(note),
        kpis=kpis, weekly=weekly, tables=tables, latest=stamp(source.get('latestDelivery')),
        films=len(catalog.get('movies',[])),countries=len(countries),date=stamp(catalog.get('generatedAt')),
        rolling=rolling, files=files, volume=f'{gb*1000:.3f}', cost=f'${cost:.5f}')
    output.with_suffix('.html').write_text(html)
