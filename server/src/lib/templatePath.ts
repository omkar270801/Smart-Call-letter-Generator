import path from 'path';

const templateDirectory = path.resolve(__dirname, '../../uploads/templates');
const templateUrlPrefix = '/uploads/templates/';

export function resolveTemplatePath(documentPath: string): string | null {
  if (!documentPath.startsWith(templateUrlPrefix)) return null;
  const fileName = documentPath.slice(templateUrlPrefix.length);
  if (!fileName || fileName !== path.basename(fileName) || fileName.includes('\0')) return null;

  const resolvedPath = path.resolve(templateDirectory, fileName);
  const relativePath = path.relative(templateDirectory, resolvedPath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) return null;
  return resolvedPath;
}
