// t205u: keyboard avoidance, quick set for the suite: portrait iPhone / iPad / Android phone / Android tablet (see keyboard_audit.js)
//   node tests/keyboard_avoidance.test.js BASE [SHOTS]
process.env.KB_SET = 'portrait'; process.env.KB_SHOTS_DEFAULT = '/workspace/shots-kbd/suite';
require('./keyboard_audit.js');
