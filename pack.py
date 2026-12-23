"""打包发布用的 GreekLetterChaos.zip：先运行 helper/build.cmd，再运行 python3 pack.py [输出路径]"""
import pathlib
import sys
import zipfile

root = pathlib.Path(__file__).resolve().parent
if not (root / 'GreekLetterChaos/F8监听.exe').exists():
    sys.exit('Run helper/build.cmd on Windows first')
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else root / 'GreekLetterChaos.zip')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted((root / 'GreekLetterChaos').rglob('*')):
        if f.is_file():
            z.write(f, f.relative_to(root).as_posix())
    # 说明存成带 BOM 的 txt，Windows 上双击就能看
    guide = (root / '使用说明.md').read_text(encoding='utf-8').replace('\r\n', '\n')
    z.writestr('使用说明.txt', guide.replace('\n', '\r\n').encode('utf-8-sig'))
print(out)
