// looks-clean — the help screen.
//
// WHY A SEPARATE FILE. Help is the only output a person reads BEFORE deciding
// whether to run the tool a second time, and in the project this one is built
// from the help text was the single string that bypassed the dictionary — so
// with English as the default, the first screen a visitor saw was in Polish.
// One file, one path through `t()`, and that cannot happen again.
import { t } from '../src/lang.mjs';
import { languagesJoined } from '../src/languages.mjs';

/**
 * @param {Record<string, { arg: string, descKey: string, options: string | null }>} COMMANDS
 * @param {number} [code]
 * @returns {never}
 */
export function help(COMMANDS, code = 0) {
  const w = code === 0 ? console.log : console.error;

  w(t('helpTagline'));
  w('');
  w(t('helpPrinciple'));
  w('');
  w(t('helpUsage'));
  w('  looks-clean <command> [arguments]');
  w('');
  w(t('helpLangSec'));
  w(t('helpLangEn'));
  w(t('helpLangPl'));
  w('');
  w(t('helpCommands'));
  for (const [name, c] of Object.entries(COMMANDS)) {
    w('  ' + name.padEnd(6) + c.arg);
    w('         ' + t(c.descKey, languagesJoined(t('listConjunction'))));
    if (c.options) w(t('helpOptions', c.options));
  }
  w('');

  // THE COMMAND IN THE EXAMPLES HAS TO BE ONE THAT WORKS. After a plain
  // `git clone && npm install` there is no `looks-clean` on the PATH —
  // package.json declares `bin`, but that becomes a command only after
  // `npm i -g` or `npm link`. Anyone following the help got "command not found"
  // and had to guess `npx` unaided.
  w(t('helpStart'));
  w(t('helpHowToRun'));
  w(t('helpStart1'));
  w('       npx looks-clean scan ./src --json .looks-clean/run.json');
  w(t('helpStart2'));
  w('       npx looks-clean rank .looks-clean/run.json');
  w(t('helpStart3'));
  w('');
  w(t('helpExamples'));
  w('  npx looks-clean init --dry-run');
  w('  npx looks-clean scan  ./src --rule no-timeout');
  w('  npx looks-clean scan  ./web --layer dir --minpop 4 --verbose');
  w('  npx looks-clean scan  ./src --format github');
  w('  npx looks-clean scan  ./src --quiet');
  w('  npx looks-clean scan  ./src -q');
  w('  npx looks-clean diff  before.json after.json');
  w('  npx looks-clean rules');
  w('  npx looks-clean --mcp');
  w('');
  // THE EXIT CODES BELONG IN THE HELP, not only in a README nobody opens when
  // wiring a build. `2` is the one that matters: it means the run could not
  // look, and a job that treats it as failure-to-find has been told the
  // opposite of what happened.
  w(t('usageExitTitle'));
  w(t('usageExit0'));
  w(t('usageExit1'));
  w(t('usageExit2'));
  w(t('usageExit2b'));
  w(t('usageExit2c'));
  w(t('usageExit2d'));
  w('');
  w(t('helpReading'));
  w(t('helpReading1'));
  w(t('helpReading2'));
  w(t('helpReading3'));
  w(t('helpReading4'));

  process.exit(code);
}

/** The `rules` screen: what the four are, and which of them needs neighbours. */
/**
 * @param {string[]} RULE_IDS
 * @param {Record<string, boolean>} needsPopulation
 * @returns {never}
 */
export function rules(RULE_IDS, needsPopulation) {
  console.log(t('rulesTitle'));
  console.log('');
  RULE_IDS.forEach((id, i) => {
    console.log('  ' + (i + 1) + '. ' + id.padEnd(18) +
      (needsPopulation[id] ? t('rulesNeedsPop') : t('rulesNoPop')));
    console.log('     ' + t('ruleDesc.' + id));
    console.log('');
  });
  console.log(t('rulesFooter'));
  process.exit(0);
}
