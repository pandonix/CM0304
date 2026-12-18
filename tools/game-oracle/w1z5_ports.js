#!/usr/bin/env node
// W1-Z5: the addresses every port registration of the step runner
// (w1s_steps.js regAll, the "other" setup) gives a port for, one hex
// address per line. w1z5_tree.py marks the call tree with it.
//
//   node tools/game-oracle/w1z5_ports.js [--src DIR] > copy/game-oracle/w1z5/ports.txt
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const argv = process.argv.slice(2);
const SRC = argv[0] === '--src' ? path.resolve(argv[1]) : path.join(ROOT, 'src');
const W1S = require('./w1s_steps.js');
const Rt = require(path.join(SRC, 'game', 'game-rt.js'));
const { regAll } = W1S.legSetups(SRC);
const R = new Rt.Runtime(null, null, 0x01000000);
regAll(R);
process.stdout.write([...R.ports.keys()].sort((a, b) => a - b).map(a => (a >>> 0).toString(16).padStart(8, '0')).join('\n') + '\n');
