import pathlib
src = pathlib.Path('src')
html = (src/'template.html').read_text(encoding='utf-8')
for key, f in [('TEAMS','teams.js'),('ENGINE','engine.js'),('APP','app.js')]:
    html = html.replace(f'/*{key}*/', (src/f).read_text(encoding='utf-8'))
out = pathlib.Path('dist'); out.mkdir(exist_ok=True)
(out/'index.html').write_text(html, encoding='utf-8')
print('built', len(html), 'bytes')
