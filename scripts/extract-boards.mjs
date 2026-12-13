// Liest Klipper-Beispielkonfigurationen (config/generic-*.cfg) und extrahiert die Pinbelegung als JSON.
// Quelle: https://github.com/Klipper3d/klipper/tree/master/config (GPL-3.0) – übernommen werden nur Pin-Zuordnungen.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = process.argv[2], out = process.argv[3];
const boards = {};
for (const f of readdirSync(dir).filter((f) => f.endsWith('.cfg'))) {
  const lines = readFileSync(`${dir}/${f}`, 'utf8').split('\n');
  const blocks = []; let cur = null;
  for (const raw of lines) {
    const line = raw.replace(/^\s*#\s?/, (m) => (raw.trim().startsWith('#[') || /^#\w+\s*:/.test(raw.trim()) ? '' : m)).trim();
    const sec = line.match(/^\[([^\]]+)\]/);
    if (sec) { cur = { name: sec[1].trim(), kv: {} }; blocks.push(cur); continue; }
    const kv = line.match(/^(\w+)\s*:\s*([^#]*)/);
    if (kv && cur && !raw.trim().startsWith('# ')) cur.kv[kv[1]] = kv[2].trim();
  }
  const steppers = blocks.filter((b) => (/^stepper_|^extruder\d*$|^stepper_$/.test(b.name) || b.name === 'extruder') && b.kv.step_pin);
  const tmcs = blocks.filter((b) => /^tmc\d+/.test(b.name) && (b.kv.uart_pin || b.kv.cs_pin));
  const drivers = steppers.map((s, i) => ({ step: s.kv.step_pin, dir: s.kv.dir_pin, enable: s.kv.enable_pin, endstop: s.kv.endstop_pin, uart: tmcs[i]?.kv.uart_pin, tx: tmcs[i]?.kv.tx_pin, addr: tmcs[i]?.kv.uart_address, cs: tmcs[i]?.kv.cs_pin, spi: tmcs[i]?.kv.spi_bus }));
  const ext = blocks.filter((b) => /^extruder\d*$/.test(b.name) && b.kv.heater_pin);
  const bed = blocks.find((b) => b.name === 'heater_bed');
  const fans = blocks.filter((b) => /fan/.test(b.name) && b.kv.pin).map((b) => b.kv.pin);
  const probe = blocks.find((b) => /^(bltouch|probe)$/.test(b.name));
  const mcu = blocks.find((b) => b.name === 'mcu');
  const spiB = blocks.find((b) => b.kv.spi_software_sclk_pin);
  const spiSoft = spiB ? { sclk: spiB.kv.spi_software_sclk_pin, mosi: spiB.kv.spi_software_mosi_pin, miso: spiB.kv.spi_software_miso_pin } : null;
  const spiCs = blocks.filter((b) => /^tmc(2130|5160)/.test(b.name) && b.kv.cs_pin).map((b) => ({ cs: b.kv.cs_pin, bus: b.kv.spi_bus }));
  const header = lines.filter((l) => l.startsWith('#')).slice(0, 14).join(' ');
  const mcuChip = (header.match(/select the (\w+)/i) || [])[1];
  boards[f.replace(/\.cfg$/, '')] = {
    drivers, heaters: ext.map((e) => ({ pin: e.kv.heater_pin, sensor: e.kv.sensor_pin })), bed: bed ? { pin: bed.kv.heater_pin, sensor: bed.kv.sensor_pin } : null,
    fans: [...new Set(fans)], probe: probe ? (probe.kv.sensor_pin ? { sensor: probe.kv.sensor_pin, control: probe.kv.control_pin } : { pin: probe.kv.pin }) : null,
    serial: mcu?.kv.serial || mcu?.kv.canbus_uuid, mcu: mcuChip, spiSoft, spiCs,
  };
}
writeFileSync(out, JSON.stringify(boards, null, 1));
for (const [k, b] of Object.entries(boards)) console.log(k, 'drivers', b.drivers.length, 'uart', b.drivers.filter((d) => d.uart || d.cs).length, 'heaters', b.heaters.length, 'fans', b.fans.length, 'bed', !!b.bed, 'probe', JSON.stringify(b.probe), b.mcu);
