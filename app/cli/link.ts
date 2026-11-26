// node-hid transport shared by the CLI tools: feature reports on the command interface, pages on the screen interface.
import HID from 'node-hid';
import { USB_PID, USB_VID, CMD_USAGE_PAGE, LCD_USAGE_PAGE, DONGLE_VID, DONGLE_PID } from '../src/protocol/constants.ts';
import type { HidLink } from '../src/protocol/runner.ts';

export function open(): { link: HidLink; close: () => void } {
  const all = HID.devices(USB_VID, USB_PID);
  const cmdInfo = all.find((d) => d.usagePage === CMD_USAGE_PAGE);
  if (!cmdInfo?.path) {
    const dongle = HID.devices(DONGLE_VID, DONGLE_PID).length > 0;
    throw new Error(dongle ? 'Only the 2.4G receiver is connected. Settings need the USB cable.' : 'Keyboard not found (USB).');
  }
  const cmd = new HID.HID(cmdInfo.path);
  const lcdInfo = all.find((d) => d.usagePage === LCD_USAGE_PAGE);
  const lcd = lcdInfo?.path ? new HID.HID(lcdInfo.path) : null;
  const link: HidLink = {
    async sendFeature(data) {
      cmd.sendFeatureReport([0, ...data]);
    },
    async receiveFeature() {
      const r = Uint8Array.from(cmd.getFeatureReport(0, 65));
      return r.length === 65 ? r.subarray(1) : r.subarray(0, 64);
    },
    async writePage(data) {
      if (!lcd) throw new Error('screen interface missing');
      lcd.write([0, ...data]);
    },
    async readPageAck(ms) {
      if (!lcd) return null;
      const r = lcd.readTimeout(ms);
      return r.length ? Uint8Array.from(r) : null;
    },
  };
  return { link, close: () => { cmd.close(); lcd?.close(); } };
}

export function devices() {
  return [...HID.devices(USB_VID, USB_PID), ...HID.devices(DONGLE_VID, DONGLE_PID)];
}
