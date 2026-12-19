/**
 * Generates typed models from a JSON sample for four target languages.
 *
 * The sample is walked once into a small type tree; each language then renders
 * that tree. Objects reachable from the root become named declarations, and a
 * nested object whose key already names a declaration is reused instead of
 * duplicated.
 */

export type TargetLanguage = 'typescript' | 'go' | 'python' | 'java';
export type CodegenLocale = 'en' | 'zh';

export interface Bi {
  en: string;
  zh: string;
}

type NodeType =
  | { kind: 'object'; properties: Record<string, NodeType> }
  | { kind: 'array'; items: NodeType }
  | { kind: 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'any' };

const pascal = (value: string): string =>
  value
    .replace(/[^a-zA-Z0-9]+(.)?/g, (_, character: string | undefined) => (character ? character.toUpperCase() : ''))
    .replace(/^(.)/, (character) => character.toUpperCase());

const camel = (value: string): string => {
  const upper = pascal(value);
  return upper.charAt(0).toLowerCase() + upper.slice(1);
};

export const inferType = (sample: unknown): NodeType => {
  if (sample === null) return { kind: 'null' };
  if (Array.isArray(sample)) {
    const first = sample.find((entry) => entry !== null && entry !== undefined);
    return { kind: 'array', items: first === undefined ? { kind: 'any' } : inferType(first) };
  }
  if (typeof sample === 'object') {
    const properties: Record<string, NodeType> = {};
    for (const [key, value] of Object.entries(sample as Record<string, unknown>)) properties[key] = inferType(value);
    return { kind: 'object', properties };
  }
  if (typeof sample === 'number') return { kind: Number.isInteger(sample) ? 'integer' : 'number' };
  if (typeof sample === 'string') return { kind: 'string' };
  if (typeof sample === 'boolean') return { kind: 'boolean' };
  return { kind: 'any' };
};

interface Declaration {
  name: string;
  properties: Array<{ key: string; type: NodeType; typeName: string }>;
}

/** Walks the tree and collects one declaration per distinct object shape. */
const collect = (root: NodeType, rootName: string, language: TargetLanguage) => {
  const declarations: Declaration[] = [];
  const byName = new Set<string>();

  const scalars: Record<TargetLanguage, Partial<Record<NodeType['kind'], string>>> = {
    typescript: { string: 'string', integer: 'number', number: 'number', boolean: 'boolean', null: 'null', any: 'unknown' },
    go: { string: 'string', integer: 'int64', number: 'float64', boolean: 'bool', null: 'any', any: 'any' },
    python: { string: 'str', integer: 'int', number: 'float', boolean: 'bool', null: 'None', any: 'Any' },
    java: { string: 'String', integer: 'long', number: 'double', boolean: 'Boolean', null: 'Object', any: 'Object' }
  };

  const typeName = (type: NodeType, hint: string): string => {
    if (type.kind === 'object') return declare(type, hint);
    if (type.kind === 'array') {
      const inner = typeName(type.items, hint);
      return language === 'python' ? `List[${inner}]` : language === 'java' ? `List<${inner}>` : `${inner}[]`;
    }
    return scalars[language][type.kind] ?? 'unknown';
  };

  const declare = (type: Extract<NodeType, { kind: 'object' }>, hint: string): string => {
    const name = pascal(hint) || 'Item';
    if (byName.has(name)) return name;
    byName.add(name);
    const declaration: Declaration = { name, properties: [] };
    declarations.push(declaration);
    for (const [key, value] of Object.entries(type.properties)) {
      declaration.properties.push({ key, type: value, typeName: typeName(value, key) });
    }
    return name;
  };

  const rootNameResolved = root.kind === 'object' ? declare(root, rootName) : '';
  return { declarations, rootName: rootNameResolved, rootType: root };
};

export interface GenerateOptions {
  rootName: string;
  language: TargetLanguage;
  locale: CodegenLocale;
}

export const generateModel = (sample: unknown, options: GenerateOptions): string => {
  const { rootName, language } = options;
  const tree = inferType(sample);
  const { declarations, rootType } = collect(tree, rootName, language);

  if (language === 'typescript') {
    if (tree.kind !== 'object') return `type ${pascal(rootName)} = ${renderTsType(tree, rootName)};`;
    return declarations.map((declaration) => {
      const fields = declaration.properties
        .map((property) => `  ${camel(property.key)}: ${renderTsType(property.type, property.typeName)};`)
        .join('\n');
      return `export interface ${declaration.name} {\n${fields}\n}`;
    }).join('\n\n');
  }

  if (language === 'go') {
    if (tree.kind !== 'object') return `type ${pascal(rootName)} = ${renderTsType(tree, rootName)}`;
    return declarations.map((declaration) => {
      const fields = declaration.properties
        .map((property) => `\t${pascal(property.key)} ${property.typeName} \`json:"${property.key}"\``)
        .join('\n');
      return `type ${declaration.name} struct {\n${fields}\n}`;
    }).join('\n\n');
  }

  if (language === 'python') {
    const lines = ['from dataclasses import dataclass', 'from typing import Any, List'];
    for (const declaration of declarations) {
      lines.push('', '@dataclass', `class ${declaration.name}:`);
      if (declaration.properties.length === 0) lines.push('    pass');
      for (const property of declaration.properties) {
        lines.push(`    ${property.key.replace(/[^a-zA-Z0-9_]/g, '_')}: ${pyFieldType(property)}`);
      }
    }
    if (tree.kind !== 'object') return `from typing import Any\n\nItem = Any  # ${JSON.stringify(tree.kind)}`;
    return lines.join('\n');
  }

  // Java
  return declarations.map((declaration) => {
    const fields = declaration.properties
      .map((property) => `    private ${property.typeName} ${camel(property.key)};`)
      .join('\n');
    const accessors = declaration.properties.map((property) => {
      const name = camel(property.key);
      const capitalized = pascal(property.key);
      return `    public ${property.typeName} get${capitalized}() {\n        return ${name};\n    }\n\n    public void set${capitalized}(${property.typeName} ${name}) {\n        this.${name} = ${name};\n    }`;
    }).join('\n\n');
    return `public class ${declaration.name} {\n${fields}\n\n${accessors}\n}`;
  }).join('\n\n');
};

const pyFieldType = (property: { type: NodeType; typeName: string }): string =>
  property.type.kind === 'object' ? property.typeName : property.typeName;

const renderTsType = (type: NodeType, hint: string): string => {
  switch (type.kind) {
    case 'string': return 'string';
    case 'integer':
    case 'number': return 'number';
    case 'boolean': return 'boolean';
    case 'null': return 'null';
    case 'any': return 'unknown';
    case 'array': return `${renderTsType(type.items, hint)}[]`;
    default: return pascal(hint) || 'Item';
  }
};

const renderJavaType = (type: NodeType): string => {
  switch (type.kind) {
    case 'string': return 'String';
    case 'integer': return 'long';
    case 'number': return 'double';
    case 'boolean': return 'Boolean';
    case 'null': return 'Object';
    case 'any': return 'Object';
    case 'array': return `List<${renderJavaType(type.items)}>`;
    default: return 'Object';
  }
};

const renderPyType = (type: NodeType): string => {
  switch (type.kind) {
    case 'string': return 'str';
    case 'integer': return 'int';
    case 'number': return 'float';
    case 'boolean': return 'bool';
    case 'null': return 'None';
    case 'any': return 'Any';
    case 'array': return `List[${renderPyType(type.items)}]`;
    default: return 'Any';
  }
};

export const languageLabel = (language: TargetLanguage): string =>
  language === 'typescript' ? 'TypeScript' : language === 'go' ? 'Go' : language === 'python' ? 'Python' : 'Java';
