import json, os, sys
sys.stdout.reconfigure(encoding='utf-8')
d = json.load(open('tmp_gps_20241214-16.json', encoding='utf-8'))

def num(f):
    b = os.path.basename(f)
    return int(b.split('_')[1].split('.')[0])

recs = {}
for r in d:
    recs[num(r['file'])] = r

print('== 12-16 files ==')
for r in d:
    if '2024-12-16' in r['file']:
        print(os.path.basename(r['file']), r.get('dt'), r.get('lat'), r.get('lon'), r.get('source'))

print('== ambiguous ==')
for n in [8889, 8892, 8895, 8917, 8919, 8921, 8924, 8927, 9066, 9070, 9109, 9112, 9113]:
    r = recs.get(n)
    if r:
        base = os.path.basename(r['file'])
        print(n, r.get('dt'), round(r.get('lat', 0), 4), round(r.get('lon', 0), 4), base)

print('== last files ==')
for n in sorted(recs)[-10:]:
    r = recs[n]
    print(n, r.get('dt'), round(r.get('lat', 0), 4), round(r.get('lon', 0), 4))
