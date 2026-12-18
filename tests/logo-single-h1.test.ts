/** #1803 the brand name in the Logo is not a heading: a public page keeps one <h1>, its own title. */
import fs from 'fs';
import path from 'path';

it('Logo does not render an <h1>', () => {
  const source = fs.readFileSync(path.join(__dirname, '../packages/ui/src/components/ui/logo.tsx'), 'utf8');
  expect(source).not.toMatch(/<h1[\s>]/);
});
