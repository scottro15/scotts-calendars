// t205u: keyboard avoidance on short screens for the suite: iPhone SE and phones on their side (see keyboard_audit.js)
//   node tests/keyboard_avoidance_short.test.js BASE [SHOTS]
process.env.KB_SET = 'short'; process.env.KB_SHOTS_DEFAULT = '/workspace/shots-kbd/suite-short';
require('./keyboard_audit.js');
