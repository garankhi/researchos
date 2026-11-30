const childProcess = require('node:child_process');
const { appendFileSync } = require('node:fs');
const { syncBuiltinESMExports } = require('node:module');

// The parser child has a deliberately empty environment. Pass only the
// telemetry destination to it, and measure the actual parser's peak RSS.
if (process.env.RES179_E2E_PARSER_RSS_FILE) {
  if (process.argv[2] === '--article-full-text-child') {
    process.once('exit', () => {
      appendFileSync(
        process.env.RES179_E2E_PARSER_RSS_FILE,
        String(process.resourceUsage().maxRSS) + '\n',
      );
    });
  } else {
    const fork = childProcess.fork;
    childProcess.fork = (file, args, options) => {
      if (!args || args[0] !== '--article-full-text-child') {
        return fork(file, args, options);
      }
      return fork(file, args, {
        ...options,
        execArgv: [...options.execArgv, '--require', __filename],
        env: {
          RES179_E2E_PARSER_RSS_FILE: process.env.RES179_E2E_PARSER_RSS_FILE,
        },
      });
    };
    syncBuiltinESMExports();
  }
}
