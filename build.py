#!/usr/bin/env python3
"""打包家庭上网守护（本地版）路由器安装包：dist/doti-kids-router_<版本>-1_all.ipk。
加 --apk 可在 Alpine / apk-tools 3 环境同时打 dist/doti-kids-router-<版本>-r1.apk。

纯脚本包，不依赖 OpenWrt SDK，无第三方运行依赖，支持完全离线安装。
"""
import datetime
import gzip
import io
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import blocklist

HERE = os.path.dirname(os.path.abspath(__file__))
MTIME = int(os.environ.get('SOURCE_DATE_EPOCH') or 1767225600)
FILES = os.path.join(HERE, 'files')
VERSION = re.search(
    r"const VERSION = '([^']+)'",
    open(os.path.join(FILES, 'usr/sbin/doti'), encoding='utf-8').read(),
).group(1)
PKG, FULL = 'doti-kids-router', f'{VERSION}-1'
REPO_URL = 'https://github.com/techaipanda/doti-kids-router'

BINARY_EXTS = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico'}


def _released():
    t = os.environ.get('DOTI_RELEASED_AT')
    if not t:
        try:
            t = subprocess.run(
                ['git', '-C', HERE, 'log', '-1', '--format=%ct'],
                capture_output=True, text=True, check=True,
            ).stdout.strip()
        except Exception:
            t = ''
    if not t.isdigit():
        return datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y-%m-%d')
    return datetime.datetime.fromtimestamp(int(t), datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y-%m-%d')


RELEASED = _released()
EXEC = ('usr/sbin/', 'usr/libexec/doti/', 'etc/init.d/', 'etc/uci-defaults/')
CGI = '/usr/libexec/doti/cgi'
_cgi = open(os.path.join(FILES, 'usr/libexec/doti/cgi'), encoding='utf-8').read()


def _api(name):
    m = re.search(r'^const ' + name + r' = \{(.*?)\};', _cgi, re.M | re.S)
    return re.findall(r'(\w+):', m.group(1)) if m else []


PUB = _api('PUB')
PUB_ADMIN = _api('PUB_ADMIN')
ADMIN = _api('ADMIN')

CONTROL = f"""Package: {PKG}
Version: {FULL}
Depends: libc, ucode, ucode-mod-fs, uhttpd, nftables, firewall4
Section: net
Architecture: all
Maintainer: FamilyGuard Local Edition
Description: 家庭上网守护（本地版）：基于 OpenWrt 的本地化孩子上网时间管理插件，无微信及云端依赖，支持手机浏览器局域网直接控制。
"""

PREINST = """#!/bin/sh
[ "${IPKG_NO_SCRIPT}" = "1" ] && exit 0
v=""
[ -r "${IPKG_INSTROOT}/etc/openwrt_release" ] && . "${IPKG_INSTROOT}/etc/openwrt_release" && v="$DISTRIB_RELEASE"
case "$v" in SNAPSHOT|"") exit 0 ;; esac
maj=${v%%.*}; rest=${v#*.}; min=${rest%%.*}
case "$maj$min" in *[!0-9]*) exit 0 ;; esac
if [ "$maj" -lt 22 ] || { [ "$maj" -eq 22 ] && [ "$min" -lt 3 ]; }; then
\techo "家庭上网守护需要 OpenWrt 22.03 及以上（当前 $v）。安装已终止。" >&2
\texit 1
fi
exit 0
"""

POSTINST = """#!/bin/sh
[ "${IPKG_NO_SCRIPT}" = "1" ] && exit 0
[ -s ${IPKG_INSTROOT}/lib/functions.sh ] || exit 0
. ${IPKG_INSTROOT}/lib/functions.sh
default_postinst $0 $@
[ -n "${IPKG_INSTROOT}" ] && exit 0
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache 2>/dev/null
/etc/init.d/rpcd reload 2>/dev/null
exit 0
"""

PRERM = """#!/bin/sh
[ -n "${IPKG_INSTROOT}" ] && exit 0
/etc/init.d/doti stop 2>/dev/null
/etc/init.d/doti disable 2>/dev/null
for t in doti doti_limit doti_dns; do nft delete table inet $t 2>/dev/null; done
exit 0
"""


def info(name, size, mode, kind=tarfile.REGTYPE, link=''):
    ti = tarfile.TarInfo(name)
    ti.size, ti.mode, ti.type, ti.linkname = size, mode, kind, link
    ti.uid = ti.gid = 0
    ti.uname = ti.gname = 'root'
    ti.mtime = MTIME
    return ti


def targz(entries):
    buf = io.BytesIO()
    with gzip.GzipFile(filename='', mode='wb', fileobj=buf, mtime=0, compresslevel=9) as gz, \
            tarfile.open(fileobj=gz, mode='w', format=tarfile.GNU_FORMAT) as t:
        for e in entries:
            name, data, mode = e[:3]
            if len(e) > 3:
                t.addfile(info(name, 0, 0o777, tarfile.SYMTYPE, e[3]))
            elif data is None:
                t.addfile(info(name, 0, mode, tarfile.DIRTYPE))
            else:
                t.addfile(info(name, len(data), mode), io.BytesIO(data))
    return buf.getvalue()


def apk_scripts(name, extra_post='', extra_prerm='', restart=''):
    head = f"""#!/bin/sh
[ -s ${{IPKG_INSTROOT}}/lib/functions.sh ] || exit 0
. ${{IPKG_INSTROOT}}/lib/functions.sh
export root="${{IPKG_INSTROOT}}"
export pkgname="{name}"
"""
    post = head + 'default_postinst\n' + extra_post + 'exit 0\n'
    upgrade = head.replace('#!/bin/sh\n', '#!/bin/sh\nexport PKG_UPGRADE=1\n') + 'default_postinst\n' + extra_post + restart + 'exit 0\n'
    prerm = '#!/bin/sh\n[ -n "${IPKG_INSTROOT}" ] && exit 0\n' + extra_prerm + 'exit 0\n'
    return post, upgrade, prerm


def read_normalized(path):
    data = open(path, 'rb').read()
    ext = os.path.splitext(path)[1].lower()
    if ext not in BINARY_EXTS and b'\x00' not in data:
        data = data.replace(b'\r\n', b'\n')
    return data


def tree(base, exec_prefixes):
    out, size = [], 0
    for root, dirs, files in os.walk(base):
        dirs.sort()
        rel = os.path.relpath(root, base).replace(os.sep, '/')
        if rel != '.':
            out.append(('./' + rel + '/', None, 0o755))
        for f in sorted(files):
            if f.startswith('.'):
                continue
            p = os.path.join(root, f)
            r = os.path.relpath(p, base).replace(os.sep, '/')
            data = read_normalized(p)
            size += len(data)
            out.append(('./' + r, data, 0o755 if r.startswith(exec_prefixes) else 0o644))
    return out, size


def with_parents(entries):
    dirs_seen = {}
    files = []
    for e in entries:
        if e[0].endswith('/'):
            dirs_seen.setdefault(e[0], e)
        else:
            files.append(e)
            parts = e[0].rstrip('/').split('/')[:-1]
            for i in range(2, len(parts) + 1):
                d = '/'.join(parts[:i]) + '/'
                dirs_seen.setdefault(d, (d, None, 0o755))
    sorted_dirs = sorted(dirs_seen.values(), key=lambda e: (e[0].count('/'), e[0]))
    sorted_files = sorted(files, key=lambda e: e[0])
    return sorted_dirs + sorted_files


def ipk(path, control, scripts, data):
    data = with_parents(data)
    ctl = targz([('./', None, 0o755), ('./control', control.encode(), 0o644)] + [('./' + n, b.encode(), 0o755) for n, b in scripts])
    dat = targz([('./', None, 0o755)] + data)
    with open(path, 'wb') as f:
        f.write(targz([('./debian-binary', b'2.0\n', 0o644), ('./data.tar.gz', dat, 0o644), ('./control.tar.gz', ctl, 0o644)]))


APK_INFO = {'arch': 'noarch', 'license': 'Apache-2.0', 'origin': PKG, 'url': REPO_URL, 'maintainer': 'FamilyGuard Local Edition'}


def apk(path, name, version, depends, desc, scripts, data):
    data = with_parents(data)
    with tempfile.TemporaryDirectory() as td:
        root, sd = os.path.join(td, 'root'), os.path.join(td, 'scripts')
        os.makedirs(root); os.makedirs(sd)
        files = []
        for e in data:
            p = os.path.join(root, e[0][2:])
            if len(e) > 3:
                os.symlink(e[3], p); files.append('/' + e[0][2:])
            elif e[1] is None:
                os.makedirs(p, exist_ok=True); os.chmod(p, 0o755)
            else:
                open(p, 'wb').write(e[1]); os.chmod(p, e[2]); files.append('/' + e[0][2:])
        lst = f'/lib/apk/packages/{name}.list'
        os.makedirs(os.path.join(root, 'lib/apk/packages'), exist_ok=True)
        open(root + lst, 'w', newline='\n').write('\n'.join(sorted(files + [lst])) + '\n')
        args = ['apk', 'mkpkg', '--files', root, '--output', path,
                '--info', f'name:{name}', '--info', f'version:{version}-r1', '--info', f'description:{desc}',
                '--info', 'depends:' + ' '.join(depends)]
        for k, v in APK_INFO.items():
            args += ['--info', f'{k}:{v}']
        for t, body in scripts:
            sp = os.path.join(sd, t)
            open(sp, 'w', newline='\n').write(body); os.chmod(sp, 0o755)
            args += ['--script', f'{t}:{sp}']
        for dp, dirs, fs_ in os.walk(root, topdown=False):
            for n in fs_ + dirs:
                os.utime(os.path.join(dp, n), (MTIME, MTIME), follow_symlinks=False)
        os.utime(root, (MTIME, MTIME))
        subprocess.run(args, check=True)


def data_entries():
    out, size = tree(FILES, EXEC)
    for d in ['./www-doti/', './www-doti/pub/', './www-doti/pub/doti/', './www-doti/admin/', './www-doti/admin/doti/']:
        out.append((d, None, 0o755))
    for e in PUB:
        out.append(('./www-doti/pub/doti/' + e, None, 0, CGI))
    for e in list(dict.fromkeys(PUB_ADMIN + ADMIN)):
        out.append(('./www-doti/admin/doti/' + e, None, 0, CGI))
    with tempfile.TemporaryDirectory() as bd:
        blocklist.generate(bd)
        out.append(('./usr/share/doti/blocklist/', None, 0o755))
        for f in sorted(os.listdir(bd)):
            b = read_normalized(os.path.join(bd, f))
            out.append(('./usr/share/doti/blocklist/' + f, b, 0o644))
            size += len(b)
    v = (VERSION + '\n').encode()
    out.append(('./usr/share/doti/version', v, 0o644))
    out.append(('./usr/share/doti/released', (RELEASED + '\n').encode(), 0o644))
    return out, size + len(v)


DEPENDS = re.search(r'^Depends: (.*)$', CONTROL, re.M).group(1).split(', ')
DESC = re.search(r'^Description: (.*)$', CONTROL, re.M).group(1)
APK_POST_EXTRA = """[ -n "${IPKG_INSTROOT}" ] && exit 0
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache 2>/dev/null
/etc/init.d/rpcd reload 2>/dev/null
"""


def build_apk():
    if not shutil.which('apk'):
        sys.exit('打 apk 包需要 apk-tools 3（apk mkpkg）')
    data, _ = data_entries()
    post, upgrade, prerm = apk_scripts(
        PKG,
        extra_post=APK_POST_EXTRA,
        restart='/etc/init.d/doti restart\n',
        extra_prerm=PRERM.split('\n', 2)[2].rsplit('exit 0', 1)[0],
    )
    out = os.path.join(HERE, 'dist', f'{PKG}-{VERSION}-r1.apk')
    apk(out, PKG, VERSION, DEPENDS, DESC, [('pre-install', PREINST), ('post-install', post), ('post-upgrade', upgrade), ('pre-deinstall', prerm)], data)
    print(out, f'{os.path.getsize(out)} 字节，{len([d for d in data if d[1] is not None])} 个文件')


def main():
    os.makedirs(os.path.join(HERE, 'dist'), exist_ok=True)
    data, size = data_entries()
    out = os.path.join(HERE, 'dist', f'{PKG}_{FULL}_all.ipk')
    ipk(out, CONTROL + f'Installed-Size: {size}\n', [('preinst', PREINST), ('postinst', POSTINST), ('prerm', PRERM)], data)
    print(out, f'{os.path.getsize(out)} 字节，{len([d for d in data if d[1] is not None])} 个文件')
    if '--apk' in sys.argv[1:]:
        build_apk()


if __name__ == '__main__':
    sys.exit(main())
