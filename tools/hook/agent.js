// Frida agent: passive, read-only logging of what DeviceDriver.exe (official app) sends to / reads from the keyboard.
// Never modifies arguments or return values. Logs only handles whose device path contains vid_0c45.
'use strict';

const IMAGE_BASE = 0x400000;
const main = Process.mainModule;
const va = (x) => main.base.add(x - IMAGE_BASE);

// hidapi routines statically linked into DeviceDriver.exe (SHA-256 e92e83b8…, see analysis/static/hidapi-callers.txt)
const HIDAPI = {
  hid_write: 0x451130,
  hid_read: 0x451210,
  hid_send_feature_report: 0x451350,
  hid_get_feature_report: 0x4513f0,
};

const handles = new Map(); // handle (string) -> device path
const MAX = 4200;

function hex(p, n) {
  if (p.isNull() || n <= 0) return '';
  const b = new Uint8Array(p.readByteArray(Math.min(n, MAX)));
  let s = '';
  for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
  return s;
}
const iface = (path) => (path ? (path.match(/mi_0\d(&col0\d)?/i) || [path])[0].toLowerCase() : null);
function emit(o) { o.t = Date.now(); send(o); }
function pathOfDev(dev) {
  try { return handles.get(dev.readPointer().toString()) || null; } catch (e) { return null; }
}

// --- handle -> path mapping -------------------------------------------------
const kb = Process.findModuleByName('kernelbase.dll') || Process.getModuleByName('kernel32.dll');
for (const [name, wide] of [['CreateFileW', true], ['CreateFileA', false]]) {
  const f = kb.findExportByName(name);
  if (!f) continue;
  Interceptor.attach(f, {
    onEnter(a) {
      try { this.path = wide ? a[0].readUtf16String() : a[0].readAnsiString(); } catch (e) { this.path = null; }
    },
    onLeave(r) {
      if (this.path && /vid_0c45/i.test(this.path)) {
        handles.set(r.toString(), this.path);
        emit({ ev: 'open', path: this.path, iface: iface(this.path), h: r.toString() });
      }
    },
  });
}
const closeH = kb.findExportByName('CloseHandle');
if (closeH) Interceptor.attach(closeH, {
  onEnter(a) {
    const k = a[0].toString();
    if (handles.has(k)) { emit({ ev: 'close', iface: iface(handles.get(k)), h: k }); handles.delete(k); }
  },
});
const writeF = kb.findExportByName('WriteFile');
if (writeF) Interceptor.attach(writeF, {
  onEnter(a) {
    const p = handles.get(a[0].toString());
    if (!p) return;
    const n = a[2].toInt32();
    emit({ ev: 'WriteFile', iface: iface(p), n, data: hex(a[1], n) });
  },
});
const ioctl = kb.findExportByName('DeviceIoControl');
if (ioctl) Interceptor.attach(ioctl, {
  onEnter(a) {
    const p = handles.get(a[0].toString());
    if (!p) return;
    this.p = p; this.code = a[1].toUInt32(); this.out = a[4]; this.outLen = a[5].toInt32();
    const inLen = a[3].toInt32();
    emit({ ev: 'ioctl', iface: iface(p), code: this.code.toString(16), inLen, in: hex(a[2], inLen), outLen: this.outLen });
  },
  onLeave(r) {
    if (!this.p || r.toInt32() === 0 || this.outLen <= 0) return;
    emit({ ev: 'ioctl-out', iface: iface(this.p), code: this.code.toString(16), out: hex(this.out, this.outLen) });
  },
});

// --- hidapi level (gives complete read buffers after completion) ------------
Interceptor.attach(va(HIDAPI.hid_write), {
  onEnter(a) { const n = a[2].toInt32(); emit({ ev: 'hid_write', iface: iface(pathOfDev(a[0])), n, data: hex(a[1], n) }); },
});
Interceptor.attach(va(HIDAPI.hid_send_feature_report), {
  onEnter(a) { const n = a[2].toInt32(); emit({ ev: 'hid_send_feature', iface: iface(pathOfDev(a[0])), n, data: hex(a[1], n) }); },
  onLeave(r) { emit({ ev: 'hid_send_feature_ret', r: r.toInt32() }); },
});
for (const [name, ev] of [['hid_read', 'hid_read'], ['hid_get_feature_report', 'hid_get_feature']]) {
  Interceptor.attach(va(HIDAPI[name]), {
    onEnter(a) { this.dev = a[0]; this.buf = a[1]; this.len = a[2].toInt32(); },
    onLeave(r) {
      const n = r.toInt32();
      if (n > 0) emit({ ev, iface: iface(pathOfDev(this.dev)), n, data: hex(this.buf, Math.min(n, this.len)) });
    },
  });
}

// --- hid.dll (loaded at runtime) --------------------------------------------
let hidHooked = false;
function hookHid(m) {
  if (hidHooked || !m || m.name.toLowerCase() !== 'hid.dll') return;
  hidHooked = true;
  const set = m.findExportByName('HidD_SetFeature');
  if (set) Interceptor.attach(set, {
    onEnter(a) {
      const p = handles.get(a[0].toString()); const n = a[2].toInt32();
      emit({ ev: 'HidD_SetFeature', iface: iface(p), n, data: hex(a[1], n) });
    },
  });
  const get = m.findExportByName('HidD_GetFeature');
  if (get) Interceptor.attach(get, {
    onEnter(a) { this.h = a[0]; this.buf = a[1]; this.n = a[2].toInt32(); },
    onLeave(r) {
      if (r.toInt32() === 0) return;
      emit({ ev: 'HidD_GetFeature', iface: iface(handles.get(this.h.toString())), n: this.n, data: hex(this.buf, this.n) });
    },
  });
  emit({ ev: 'hooked', what: 'hid.dll' });
}
hookHid(Process.findModuleByName('hid.dll'));
if (typeof Process.attachModuleObserver === 'function') {
  Process.attachModuleObserver({ onAdded: hookHid });
} else {
  const timer = setInterval(() => { hookHid(Process.findModuleByName('hid.dll')); if (hidHooked) clearInterval(timer); }, 50);
}

emit({ ev: 'ready', base: main.base.toString(), name: main.name });
