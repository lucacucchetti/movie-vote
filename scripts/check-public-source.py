#!/usr/bin/env python3
"""Check tracked source and pending new files without displaying secret values."""
import pathlib, re, subprocess, sys
root = pathlib.Path(__file__).resolve().parents[1]
files = subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=root).decode().split('\0')
problems = []
for name in set(filter(None, files)):
    p = root / name
    if not p.is_file():
        continue
    if p.name.startswith('.env') and p.name != '.env.example':
        problems.append(name + ': environment file')
    if re.fullmatch(r'catalogue(?:\.[^/]+)?\.json', p.name):
        problems.append(name + ': licensed generated catalog')
    text = p.read_text(errors='replace')
    patterns = [r'motn-key-v4-[A-Za-z0-9]{20,}', r'AKIA[0-9A-Z]{16}', r'gh[pousr]_[A-Za-z0-9]{30,}', r'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----', r'(?i)(?:WATCHMODE_API_KEY|STREAMING_AVAILABILITY_API_KEY)\s*=\s*[a-z0-9]{20,}']
    if any(re.search(pattern, text) for pattern in patterns):
        problems.append(name + ': possible credential')
if problems:
    sys.exit('\n'.join(problems))
print('Public source check passed (heuristic; does not replace secret review).')
