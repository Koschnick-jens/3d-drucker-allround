import { generate, defaultConf } from '../src/klipper/generator';
const a = generate(defaultConf());
console.log(a.cfg); console.log(a.warnings, a.wiring);
const b = generate({ ...defaultConf(), name: 'Ender', kin: 'cartesian', size: [220, 220, 250], board: 'generic-bigtreetech-skr-mini-e3-v3.0', zMotors: 1, zDrive: 'lead8', toolhead: 'none', probe: 'bltouch', probeOffset: [-40, -10], adxl: 'rpi', extruder: 'bmg' });
console.log('---- B'); console.log(b.cfg.split('[tmc2209')[1]?.slice(0, 200)); console.log(b.warnings);
const c = generate({ ...defaultConf(), board: 'generic-bigtreetech-skr-v1.4', driver: 'tmc5160', zMotors: 2, toolhead: 'none' });
console.log('---- C'); console.log(c.cfg.match(/\[tmc5160 stepper_x\][\s\S]*?\n\n/)?.[0]); console.log(c.warnings);
