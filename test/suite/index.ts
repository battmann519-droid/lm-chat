import * as path from 'path';
import Mocha from 'mocha';
const glob: any = require('glob');

export function run(): Promise<void> {
  const testsRoot = path.resolve(__dirname);
  return new Promise((resolve, reject) => {
    const mocha = new Mocha({ ui: 'tdd', timeout: 60000 });
    try {
      const files: string[] = (glob.sync && typeof glob.sync === 'function') ? glob.sync('**/**.test.js', { cwd: testsRoot }) : [];
      files.forEach((f: string) => mocha.addFile(path.resolve(testsRoot, f)));
      mocha.run((failures: number) => {
        if (failures > 0) reject(new Error(`${failures} tests failed.`));
        else resolve();
      });
    } catch (err) {
      reject(err);
    }
  });
}
