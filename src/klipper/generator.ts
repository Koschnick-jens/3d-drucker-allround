import { BOARDS, EBB, type DriverPins } from './boards';

export type Kin = 'corexy' | 'cartesian';
export type ProbeKind = 'endstop' | 'bltouch' | 'inductive' | 'klicky' | 'beacon' | 'eddy';
export interface KConf {
  name: string; kin: Kin; size: [number, number, number]; board: string;
  driver: 'tmc2209' | 'tmc5160';
  zMotors: 1 | 2 | 3 | 4; zDrive: 'lead8' | 'lead2' | 'belt';
  belt: 20 | 16; deg09: boolean;
  extruder: keyof typeof EXTRUDERS; hotendSensor: keyof typeof SENSORS; bedSensor: keyof typeof SENSORS;
  toolhead: 'none' | 'ebb';
  probe: ProbeKind; probeOffset: [number, number];
  adxl: 'none' | 'toolhead' | 'rpi' | 'beacon';
  filamentSensor: boolean; ui: 'mainsail' | 'fluidd' | 'none';
  maxVel: number; maxAccel: number; iXY: number; iZ: number; iE: number;
  macros: boolean;
}

export const EXTRUDERS = {
  orbiter2: { label: 'Orbiter 2.0', rd: '4.637', gear: '' },
  cw2: { label: 'Clockwork 2 (Stealthburner)', rd: '22.6789511', gear: '50:10' },
  bmg: { label: 'BMG / Dual-Gear 3:1', rd: '22.6789511', gear: '50:17' },
  generic: { label: 'Anderer (Startwert, kalibrieren!)', rd: '33.500', gear: '' },
};
export const SENSORS = {
  ntc3950: { label: 'NTC 100K 3950 (Standard)', type: 'Generic 3950', extra: '' },
  semitec: { label: 'ATC Semitec 104GT-2 (E3D, Dragon)', type: 'ATC Semitec 104GT-2', extra: '' },
  semitecNT: { label: 'Semitec 104NT-4 (Revo, Rapido)', type: 'ATC Semitec 104NT-4-R025H42G', extra: '' },
  pt1000: { label: 'PT1000', type: 'PT1000', extra: 'pullup_resistor: 2200   # nur bei gestecktem 2,2k-Jumper, sonst 4700' },
  slice450: { label: 'Slice Engineering 450 °C', type: 'SliceEngineering 450', extra: '' },
};
export const PROBES: Record<ProbeKind, string> = {
  endstop: 'Kein Sensor (Z-Endschalter)', bltouch: 'BLTouch / 3DTouch', inductive: 'Induktiv (PL-08N o. ä.)',
  klicky: 'Klicky / Voron Tap (Mikroschalter)', beacon: 'Beacon (Wirbelstrom, eigenes Modul)', eddy: 'BTT Eddy USB (Klipper-nativ)',
};

export const defaultConf = (): KConf => ({
  name: 'Mein CoreXY', kin: 'corexy', size: [300, 300, 300], board: 'generic-bigtreetech-octopus-pro-v1.1', driver: 'tmc2209',
  zMotors: 4, zDrive: 'belt', belt: 20, deg09: false, extruder: 'cw2', hotendSensor: 'ntc3950', bedSensor: 'ntc3950',
  toolhead: 'ebb', probe: 'klicky', probeOffset: [0, 19], adxl: 'toolhead', filamentSensor: true, ui: 'mainsail',
  maxVel: 300, maxAccel: 5000, iXY: 1.0, iZ: 0.8, iE: 0.5, macros: true,
});

export interface GenResult { cfg: string; wiring: { what: string; port: string; pins: string }[]; warnings: string[]; steps: string[] }

const R = 'ERSETZEN';

export function generate(c: KConf): GenResult {
  const board = BOARDS.find((b) => b.id === c.board) ?? BOARDS[0];
  const pins = board.pins;
  const warnings: string[] = [];
  const wiring: GenResult['wiring'] = [];
  const steps: string[] = [];
  const ebbPin = (p: string | undefined) => (p ?? '').replace(/EBBCan:\s*/g, 'ebb:');
  const useEbb = c.toolhead === 'ebb';
  let driver = c.driver;
  if (board.onboardDrivers && driver === 'tmc5160') { warnings.push(`${board.name} hat fest verlötete TMC2209 – TMC5160 nicht möglich, ich nehme TMC2209.`); driver = 'tmc2209'; }
  if (driver === 'tmc5160' && !pins.spiCs.length && !pins.spiSoft) { warnings.push(`Für ${board.name} enthält die Klipper-Vorlage keine SPI-Pins – TMC5160 nicht automatisch möglich, ich nehme TMC2209.`); driver = 'tmc2209'; }
  const qgl = c.zMotors === 4 && c.kin === 'corexy';
  const ztilt = (c.zMotors >= 2 && !qgl);
  if (c.zMotors === 4 && c.kin !== 'corexy') warnings.push('4 Z-Motoren ohne fliegendes Portal: ich nutze Z_TILT mit 4 Punkten.');

  // Treiberzuordnung: X, Y, Z, (Extruder), Z1..Z3
  const axes: { key: string; label: string }[] = [{ key: 'stepper_x', label: c.kin === 'corexy' ? 'Motor A / X (hinten rechts)' : 'X' }, { key: 'stepper_y', label: c.kin === 'corexy' ? 'Motor B / Y (hinten links)' : 'Y' }, { key: 'stepper_z', label: 'Z' }];
  if (!useEbb) axes.push({ key: 'extruder', label: 'Extruder' });
  for (let i = 1; i < c.zMotors; i++) axes.push({ key: `stepper_z${i}`, label: `Z${i}` });
  if (axes.length > pins.drivers.length) warnings.push(`Zu wenig Treiber: ${axes.length} nötig, ${board.name} hat ${pins.drivers.length}. ${useEbb ? '' : 'Ein Toolhead-Board (EBB) würde den Extruder übernehmen. '}Sonst größeres Board wählen oder Z-Motoren parallel anschließen.`);
  const drv = new Map<string, { d: DriverPins; idx: number }>();
  axes.forEach((a, i) => { const d = pins.drivers[i]; if (d) { drv.set(a.key, { d, idx: i }); wiring.push({ what: a.label, port: `Treiberplatz ${i + 1}`, pins: `STEP ${d.step}` }); } else wiring.push({ what: a.label, port: '— fehlt —', pins: '' }); });
  const get = (k: string) => drv.get(k)?.d ?? { step: R, dir: R, enable: R };

  const xyRd = String(c.belt * 2);
  const zRd = c.zDrive === 'lead8' ? '8' : c.zDrive === 'lead2' ? '2' : '40';
  const zGear = c.zDrive === 'belt' ? 'gear_ratio: 80:16\n' : '';
  const hasProbe = c.probe !== 'endstop';
  const [X, Y, Z] = c.size;
  const xyMax = c.kin === 'corexy';
  const out: string[] = [];
  const sec = (title: string, body: string) => out.push(body.trim() ? `[${title}]\n${body.trim()}\n` : `[${title}]\n`);
  const cmt = (t: string) => out.push(`# ${'='.repeat(60)}\n# ${t}\n# ${'='.repeat(60)}`);

  out.push(`# printer.cfg für "${c.name}" – erzeugt mit KoschiPrint (koschi-tester.de/koschiprint)\n# Board: ${board.name} (${board.mcu})${useEbb ? ' + BTT EBB36/42 CAN' : ''}\n# Pinbelegung nach den Klipper-Vorlagen (github.com/Klipper3d/klipper/tree/master/config, GPL-3.0).\n# Alles mit "${R}" musst du anpassen. Vor dem ersten Start: Drehrichtungen, Endschalter (QUERY_ENDSTOPS)\n# und Heizungen (PID_CALIBRATE) prüfen. Ohne Gewähr – Hardware zuerst ohne Riemen testen.\n`);
  if (c.ui !== 'none') out.push(`[include ${c.ui === 'mainsail' ? 'mainsail.cfg' : 'fluidd.cfg'}]\n`);

  cmt('Steuerung');
  sec('mcu', `serial: /dev/serial/by-id/usb-Klipper_${R}-if00\n# Pfad ermitteln mit: ls /dev/serial/by-id/*   (bei CAN statt serial: canbus_uuid: ...)`);
  if (useEbb) sec('mcu ebb', `canbus_uuid: ${R}\n# UUID ermitteln mit: ~/klippy-env/bin/python ~/klipper/scripts/canbus_query.py can0`);
  if (c.adxl === 'rpi') sec('mcu rpi', 'serial: /tmp/klipper_host_mcu');
  sec('printer', `kinematics: ${c.kin}\nmax_velocity: ${c.maxVel}\nmax_accel: ${c.maxAccel}\nmax_z_velocity: ${c.zDrive === 'belt' ? 15 : c.zDrive === 'lead2' ? 10 : 20}\nmax_z_accel: 350\nsquare_corner_velocity: 5.0`);

  cmt('Achsen');
  const zEnd = hasProbe ? 'probe:z_virtual_endstop' : (get('stepper_z').endstop ?? R);
  const stepper = (key: string, extra: string, rd: string, micro: number, full09 = false) => {
    const d = get(key);
    sec(key, `step_pin: ${d.step}\ndir_pin: ${d.dir}\nenable_pin: ${d.enable}\nmicrosteps: ${micro}\nrotation_distance: ${rd}\n${full09 ? 'full_steps_per_rotation: 400\n' : ''}${extra}`);
  };
  const xyEnd = (k: string) => get(k).endstop ?? R;
  stepper('stepper_x', `endstop_pin: ${xyEnd('stepper_x')}\nposition_endstop: ${xyMax ? X : 0}\nposition_max: ${X}\nhoming_speed: 50\nhoming_retract_dist: 5`, xyRd, 32, c.deg09);
  stepper('stepper_y', `endstop_pin: ${xyEnd('stepper_y')}\nposition_endstop: ${xyMax ? Y : 0}\nposition_max: ${Y}\nhoming_speed: 50\nhoming_retract_dist: 5`, xyRd, 32, c.deg09);
  const zExtra = `${zGear}endstop_pin: ${zEnd}\n${hasProbe ? '' : 'position_endstop: 0.5\n'}position_max: ${Z}\nposition_min: -5\nhoming_speed: 8\nsecond_homing_speed: 3\nhoming_retract_dist: ${c.probe === 'beacon' || c.probe === 'eddy' ? 0 : 3}`;
  stepper('stepper_z', zExtra, zRd, 16);
  for (let i = 1; i < c.zMotors; i++) stepper(`stepper_z${i}`, zGear, zRd, 16);

  cmt('Extruder und Hotend');
  const ex = EXTRUDERS[c.extruder];
  const hs = SENSORS[c.hotendSensor];
  const eD = useEbb ? { step: ebbPin(EBB.drivers[0].step), dir: ebbPin(EBB.drivers[0].dir), enable: ebbPin(EBB.drivers[0].enable) } : get('extruder');
  const heater = useEbb ? { pin: ebbPin(EBB.heaters[0].pin), sensor: ebbPin(EBB.heaters[0].sensor) } : pins.heaters[0];
  sec('extruder', `step_pin: ${eD.step}\ndir_pin: ${eD.dir}\nenable_pin: ${eD.enable}\nmicrosteps: 16\nrotation_distance: ${ex.rd}   # mit 100-mm-Test kalibrieren\n${ex.gear ? `gear_ratio: ${ex.gear}\n` : ''}nozzle_diameter: 0.400\nfilament_diameter: 1.750\nheater_pin: ${heater?.pin ?? R}\nsensor_type: ${hs.type}\nsensor_pin: ${heater?.sensor ?? R}\n${hs.extra ? hs.extra + '\n' : ''}min_temp: 0\nmax_temp: 300\nmin_extrude_temp: 170\nmax_extrude_only_distance: 150\npressure_advance: 0.04   # mit Orca-PA-Test kalibrieren\npressure_advance_smooth_time: 0.040\ncontrol: pid   # PID_CALIBRATE HEATER=extruder TARGET=245, dann SAVE_CONFIG\npid_Kp: 26.2\npid_Ki: 1.6\npid_Kd: 105`);
  if (!heater) warnings.push('Kein Hotend-Heizausgang in der Vorlage gefunden – Pins von Hand eintragen.');

  cmt('Heizbett');
  const bs = SENSORS[c.bedSensor];
  sec('heater_bed', `heater_pin: ${pins.bed?.pin ?? R}\nsensor_type: ${bs.type}\nsensor_pin: ${pins.bed?.sensor ?? R}\n${bs.extra ? bs.extra + '\n' : ''}min_temp: 0\nmax_temp: 120\ncontrol: pid   # PID_CALIBRATE HEATER=heater_bed TARGET=100, dann SAVE_CONFIG\npid_Kp: 60\npid_Ki: 2\npid_Kd: 450`);
  if (X >= 300) warnings.push('Großes Bett: Netzspannungs-Heizbett (AC) über SSR empfohlen – dann zeigt heater_pin auf den SSR-Ausgang.');

  cmt('Treiber');
  const tmc = (key: string, cur: number, d: DriverPins | undefined, idx: number, onEbb = false) => {
    if (driver === 'tmc5160' && !onEbb) {
      const cs = pins.spiCs[idx]?.cs ?? d?.cs ?? R;
      const bus = pins.spiCs[idx]?.bus;
      const spi = bus ? `spi_bus: ${bus}` : pins.spiSoft ? `spi_software_sclk_pin: ${pins.spiSoft.sclk}\nspi_software_mosi_pin: ${pins.spiSoft.mosi}\nspi_software_miso_pin: ${pins.spiSoft.miso}` : `spi_bus: ${R}`;
      sec(`tmc5160 ${key}`, `cs_pin: ${cs}\n${spi}\nrun_current: ${cur.toFixed(2)}\nsense_resistor: 0.075   # BTT TMC5160 Pro; bei anderen Modulen Datenblatt prüfen\nstealthchop_threshold: 0`);
    } else {
      const uart = onEbb ? ebbPin(EBB.drivers[0].uart) : d?.uart;
      if (!uart) { warnings.push(`Kein UART-Pin für ${key} in der Vorlage – Treiber läuft standalone, Strom per Poti einstellen.`); return; }
      sec(`tmc2209 ${key}`, `uart_pin: ${uart}\n${d?.tx && !onEbb ? `tx_pin: ${d.tx}\n` : ''}${d?.addr && !onEbb ? `uart_address: ${d.addr}\n` : ''}run_current: ${cur.toFixed(2)}\nstealthchop_threshold: 0`);
    }
  };
  for (const a of axes) { const e = drv.get(a.key); if (!e) continue; tmc(a.key, a.key === 'extruder' ? c.iE : a.key.startsWith('stepper_z') ? c.iZ : c.iXY, e.d, e.idx); }
  if (useEbb) tmc('extruder', c.iE, EBB.drivers[0], 0, true);

  cmt('Lüfter');
  const partFan = useEbb ? ebbPin(EBB.fans[0]) : pins.fans[0];
  const hotFan = useEbb ? ebbPin(EBB.fans[1]) : pins.fans[1];
  const ctrlFan = useEbb ? pins.fans[0] : pins.fans[2];
  sec('fan', `pin: ${partFan ?? R}\nkick_start_time: 0.5\noff_below: 0.10`);
  sec('heater_fan hotend_fan', `pin: ${hotFan ?? R}\nheater: extruder\nheater_temp: 50.0`);
  if (ctrlFan) sec('controller_fan board_fan', `pin: ${ctrlFan}\nstepper: stepper_x, stepper_y, stepper_z\nheater: heater_bed`);
  else warnings.push('Kein freier Lüfterausgang für den Board-Lüfter – an 24 V dauerhaft anschließen.');
  sec('temperature_sensor mcu', `sensor_type: temperature_mcu`);
  sec('temperature_sensor raspberry_pi', `sensor_type: temperature_host`);
  if (useEbb) sec('temperature_sensor ebb', 'sensor_type: temperature_mcu\nsensor_mcu: ebb');

  cmt('Z-Sensor und Homing');
  const [ox, oy] = c.probeOffset;
  const pSensor = useEbb ? ebbPin(EBB.probe?.sensor) : pins.probe?.sensor ?? get('stepper_z').endstop ?? R;
  const pCtrl = useEbb ? ebbPin(EBB.probe?.control) : pins.probe?.control ?? R;
  const pull = (p: string) => (p.startsWith('^') || p === R ? p : '^' + p);
  if (c.probe === 'bltouch') sec('bltouch', `sensor_pin: ${pull(pSensor)}\ncontrol_pin: ${pCtrl}\nx_offset: ${ox}\ny_offset: ${oy}\n#z_offset: 0   # mit PROBE_CALIBRATE ermitteln`);
  if (c.probe === 'inductive' || c.probe === 'klicky') sec('probe', `pin: ${pull(pSensor)}\nx_offset: ${ox}\ny_offset: ${oy}\n#z_offset: 0   # mit PROBE_CALIBRATE ermitteln\nspeed: 5\nlift_speed: 10\nsamples: 3\nsample_retract_dist: 2\nsamples_result: median\nsamples_tolerance: 0.01\nsamples_tolerance_retries: 3`);
  if (c.probe === 'klicky') warnings.push('Klicky braucht zusätzlich die Klicky-Makros (Docking) – github.com/jlas1/Klicky-Probe. Voron Tap braucht keine Makros, aber den Tap-Startcode.');
  if (c.probe === 'beacon') {
    sec('beacon', `serial: /dev/serial/by-id/usb-Beacon_Beacon_${R}-if00\nx_offset: ${ox}\ny_offset: ${oy}\nmesh_main_direction: x\nmesh_runs: 2\nhome_xy_position: ${X / 2}, ${Y / 2}\nhome_z_hop: 5\nhome_z_hop_speed: 30\nhome_xy_move_speed: 300\nhome_method: contact\nhome_method_when_homed: proximity\nhome_autocalibrate: unhomed`);
    warnings.push('Beacon braucht das Beacon-Klipper-Modul (github.com/beacon3d/beacon_klipper) und danach BEACON_CALIBRATE.');
  }
  if (c.probe === 'eddy') {
    sec('mcu eddy', `serial: /dev/serial/by-id/usb-Klipper_rp2040_${R}-if00`);
    sec('probe_eddy_current btt_eddy', `sensor_type: ldc1612\ni2c_mcu: eddy\ni2c_bus: i2c0f\nx_offset: ${ox}\ny_offset: ${oy}\nz_offset: 2.5`);
    sec('temperature_probe btt_eddy', 'sensor_type: Generic 3950\nsensor_pin: eddy:gpio26\nhorizontal_move_z: 2');
    warnings.push('BTT Eddy: Werte mit der BTT-Doku abgleichen, dann LDC_CALIBRATE_DRIVE_CURRENT, PROBE_EDDY_CURRENT_CALIBRATE und TEMPERATURE_PROBE_CALIBRATE ausführen.');
  }
  if (hasProbe && c.probe !== 'beacon') sec('safe_z_home', `home_xy_position: ${X / 2 - ox}, ${Y / 2 - oy}\nspeed: 150\nz_hop: 10\nz_hop_speed: 15`);

  const m = 20;
  const pmin = [Math.max(m, m + ox), Math.max(m, m + oy)];
  const pmax = [Math.min(X - m, X - m + ox), Math.min(Y - m, Y - m + oy)];
  if (hasProbe) {
    cmt('Bettnivellierung');
    const dense = c.probe === 'beacon' || c.probe === 'eddy';
    sec('bed_mesh', `speed: ${dense ? 300 : 150}\nhorizontal_move_z: ${dense ? 2 : 5}\nmesh_min: ${pmin[0]}, ${pmin[1]}\nmesh_max: ${pmax[0]}, ${pmax[1]}\nprobe_count: ${dense ? '25, 25' : X >= 300 ? '7, 7' : '5, 5'}\nalgorithm: bicubic\nfade_start: 0.6\nfade_end: 10.0\nadaptive_margin: 5   # BED_MESH_CALIBRATE ADAPTIVE=1 misst nur den belegten Bereich`);
    if (qgl) sec('quad_gantry_level', `gantry_corners:\n    -60, -10\n    ${X + 60}, ${Y + 70}\npoints:\n    ${pmin[0] + 30}, ${pmin[1]}\n    ${pmin[0] + 30}, ${pmax[1] - 20}\n    ${pmax[0] - 30}, ${pmax[1] - 20}\n    ${pmax[0] - 30}, ${pmin[1]}\nspeed: 200\nhorizontal_move_z: 10\nretries: 5\nretry_tolerance: 0.0075\nmax_adjust: 10\n# gantry_corners an deine Rahmenmaße anpassen (Voron-Werte als Startpunkt)`);
    if (ztilt) {
      const zp = c.zMotors === 2 ? [[-50, Y / 2], [X + 50, Y / 2]] : c.zMotors === 3 ? [[-50, 18], [X / 2, Y + 50], [X + 50, 18]] : [[-50, -50], [-50, Y + 50], [X + 50, Y + 50], [X + 50, -50]];
      const pp = c.zMotors === 2 ? [[pmin[0] + 10, Y / 2], [pmax[0] - 10, Y / 2]] : c.zMotors === 3 ? [[pmin[0] + 10, pmin[1] + 10], [X / 2, pmax[1] - 10], [pmax[0] - 10, pmin[1] + 10]] : [[pmin[0], pmin[1]], [pmin[0], pmax[1]], [pmax[0], pmax[1]], [pmax[0], pmin[1]]];
      sec('z_tilt', `z_positions:\n${zp.map((p) => `    ${p[0]}, ${p[1]}`).join('\n')}   # Drehpunkte der Z-Antriebe – ${R} nach Messung\npoints:\n${pp.map((p) => `    ${p[0]}, ${p[1]}`).join('\n')}\nspeed: 150\nhorizontal_move_z: 10\nretries: 5\nretry_tolerance: 0.0075`);
    }
  } else if (c.zMotors >= 2) warnings.push('Mehrere Z-Motoren ohne Z-Sensor: kein automatisches Ausrichten möglich. Ein Sensor wird dringend empfohlen.');

  if (c.adxl !== 'none') {
    cmt('Input Shaper');
    if (c.adxl === 'toolhead') {
      if (useEbb) sec('adxl345', 'cs_pin: ebb:PB12\nspi_bus: spi2_PB2_PB11_PB10\naxes_map: x,y,z');
      else { sec('adxl345', `cs_pin: ${R}\n# ADXL345 ist sonst auf dem EBB verbaut – ohne Toolhead-Board "Raspberry Pi" wählen`); warnings.push('ADXL am Toolhead ohne EBB-Board: Pins fehlen – Option „Raspberry Pi“ nehmen.'); }
    }
    if (c.adxl === 'rpi') sec('adxl345', 'cs_pin: rpi:None');
    sec('resonance_tester', `accel_chip: ${c.adxl === 'beacon' ? 'beacon' : 'adxl345'}\nprobe_points:\n    ${X / 2}, ${Y / 2}, 20`);
    sec('input_shaper', '# SHAPER_CALIBRATE ausführen, dann SAVE_CONFIG – Werte werden hier eingetragen\n#shaper_type_x: mzv\n#shaper_freq_x: 0\n#shaper_type_y: mzv\n#shaper_freq_y: 0');
    if (c.adxl === 'beacon' && c.probe !== 'beacon') warnings.push('„Beacon“ als Beschleunigungssensor geht nur mit Beacon RevH als Z-Sensor.');
  }

  cmt('Komfort');
  if (c.ui === 'none') { sec('virtual_sdcard', 'path: ~/printer_data/gcodes'); sec('pause_resume', ''); sec('display_status', ''); }
  sec('exclude_object', '');
  sec('gcode_arcs', 'resolution: 0.1');
  sec('respond', '');
  if (c.filamentSensor) {
    sec('filament_switch_sensor filament', `switch_pin: ^${R}   # freien Endschalter-Eingang verwenden\npause_on_runout: True\nrunout_gcode:\n    M118 Filament leer\ninsert_gcode:\n    M118 Filament erkannt`);
  }

  if (c.macros) {
    cmt('Makros');
    const level = qgl ? 'QUAD_GANTRY_LEVEL\n    G28 Z' : ztilt && hasProbe ? 'Z_TILT_ADJUST\n    G28 Z' : '';
    out.push(`[gcode_macro PRINT_START]
# Orca/Bambu Studio Start-G-Code:  PRINT_START BED=[bed_temperature_initial_layer_single] EXTRUDER=[nozzle_temperature_initial_layer]
gcode:
    {% set BED = params.BED|default(60)|float %}
    {% set EXTRUDER = params.EXTRUDER|default(210)|float %}
    M140 S{BED}
    M104 S150                      ; vorwärmen ohne zu tropfen
    G90
    G28
    M190 S{BED}
    ${level}${hasProbe ? `\n    BED_MESH_CALIBRATE ADAPTIVE=1` : ''}
    G1 X5 Y5 Z5 F9000
    M109 S{EXTRUDER}
    G92 E0
    G1 Z0.3 F600
    G1 X5 Y${Math.round(Y * 0.6)} E18 F1200   ; Reinigungslinie
    G1 X5.6 F3000
    G1 X5.6 Y15 E12 F1200
    G92 E0
`);
    out.push(`[gcode_macro PRINT_END]
gcode:
    {% set max_z = printer.toolhead.axis_maximum.z|float %}
    {% set z = [printer.toolhead.position.z + 10, max_z]|min %}
    M400
    G92 E0
    G1 E-2 F2400
    G91
    G1 Z{z - printer.toolhead.position.z} F900
    G90
    G1 X${X / 2} Y${Y - 10} F9000
    TURN_OFF_HEATERS
    M107
    M84
`);
    out.push(`[gcode_macro M600]
description: Filamentwechsel
gcode:
    PAUSE
`);
    if (c.ui === 'none') warnings.push('Ohne Mainsail/Fluidd fehlen PAUSE/RESUME/CANCEL_PRINT-Makros – mainsail.cfg oder fluidd.cfg einbinden.');
  }

  out.push(`#*# <---------------------- SAVE_CONFIG ---------------------->\n#*# Klipper schreibt hier automatisch PID-, Z-Offset- und Shaper-Werte hinein.\n#*#`);

  steps.push(`Firmware bauen: cd ~/klipper && make menuconfig → ${board.flash}`);
  if (useEbb) steps.push('EBB: CAN-Bus (can0, 1 Mbit) einrichten, Klipper mit „8 MHz crystal“ und CAN auf PB0/PB1 bauen (siehe BTT-Doku).');
  steps.push('printer.cfg nach ~/printer_data/config kopieren und alle ERSETZEN-Stellen ausfüllen.');
  steps.push('Ohne Riemen: STEPPER_BUZZ STEPPER=stepper_x (jede Achse) und Drehrichtung prüfen, ggf. dir_pin mit ! umkehren.');
  steps.push('QUERY_ENDSTOPS mit gedrückten und offenen Schaltern prüfen.');
  steps.push('PID_CALIBRATE für Hotend und Bett, dann SAVE_CONFIG.');
  if (hasProbe) steps.push(c.probe === 'beacon' ? 'BEACON_CALIBRATE, dann Z-Offset prüfen.' : 'PROBE_CALIBRATE (Papiertest), dann SAVE_CONFIG.');
  if (qgl) steps.push('QUAD_GANTRY_LEVEL testen.'); else if (ztilt && hasProbe) steps.push('Z_TILT_ADJUST testen.');
  if (c.adxl !== 'none') steps.push('SHAPER_CALIBRATE, dann SAVE_CONFIG.');
  steps.push('Extruder: 100 mm extrudieren und rotation_distance korrigieren, danach Pressure Advance in Orca kalibrieren.');
  return { cfg: out.join('\n'), wiring, warnings, steps };
}
