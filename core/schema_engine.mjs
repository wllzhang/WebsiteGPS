/**
 * Zero-dependency JSON Schema Draft 2020-12 validator engine for WebsiteGPS.
 * Supports $id, local and cross-file $ref, $defs, type, const, enum, required,
 * properties, patternProperties, propertyNames, additionalProperties, minProperties,
 * items, prefixItems, minItems, maxItems, uniqueItems, minimum, maximum,
 * minLength, maxLength, pattern, format (date-time, uri, hostname),
 * oneOf, anyOf, allOf, not.
 */
import fs from 'node:fs';
import path from 'node:path';

const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const HOSTNAME_RE =
  /^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

function deepEqual(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== typeof b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

function getJsonType(val) {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  if (typeof val === 'number') return Number.isInteger(val) ? 'integer' : 'number';
  return typeof val;
}

function matchesType(val, expected) {
  const actual = getJsonType(val);
  const check = (t) => {
    if (t === 'number') return actual === 'number' || actual === 'integer';
    return actual === t;
  };
  return Array.isArray(expected) ? expected.some(check) : check(expected);
}

function resolvePointer(doc, pointer) {
  if (!pointer || pointer === '#') return doc;
  const clean = pointer.startsWith('#/') ? pointer.slice(2) : pointer.startsWith('/') ? pointer.slice(1) : pointer;
  const parts = clean.split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur = doc;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) {
      return undefined;
    }
    cur = cur[part];
  }
  return cur;
}

export class SchemaRegistry {
  constructor() {
    this.byId = new Map();
    this.byBasename = new Map();
  }

  addSchema(schema, filename) {
    if (!schema || typeof schema !== 'object') {
      throw new Error('Schema must be a JSON object');
    }
    if (schema.$id) {
      this.byId.set(schema.$id, schema);
      const base = schema.$id.split('/').pop();
      if (base) this.byBasename.set(base, schema);
    }
    if (filename) {
      this.byBasename.set(path.basename(filename), schema);
    }
    return this;
  }

  loadDirectory(schemasDir) {
    const entries = fs.readdirSync(schemasDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.schema.json')) continue;
      const fullPath = path.join(schemasDir, entry.name);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      this.addSchema(parsed, entry.name);
    }
    return this;
  }

  resolveRef(ref, currentRoot) {
    if (ref.startsWith('#')) {
      return { schema: resolvePointer(currentRoot, ref), root: currentRoot };
    }
    const [uriPart, fragPart] = ref.split('#');
    let targetDoc = this.byId.get(uriPart);
    if (!targetDoc) {
      const base = uriPart.split('/').pop();
      targetDoc = this.byBasename.get(base);
    }
    if (!targetDoc) {
      throw new Error(`Unresolved schema $ref: ${ref}`);
    }
    const targetSchema = fragPart ? resolvePointer(targetDoc, '#' + fragPart) : targetDoc;
    return { schema: targetSchema, root: targetDoc };
  }

  validate(schemaOrName, data) {
    let root = schemaOrName;
    if (typeof schemaOrName === 'string') {
      root = this.byId.get(schemaOrName) || this.byBasename.get(schemaOrName);
      if (!root) {
        throw new Error(`Schema not found in registry: ${schemaOrName}`);
      }
    }
    const errors = [];
    this._validateNode(root, root, data, '$', errors);
    return { valid: errors.length === 0, errors };
  }

  _validateNode(schema, rootDoc, data, dataPath, errors) {
    if (schema === true) return;
    if (schema === false) {
      errors.push({ path: dataPath, message: 'Value disallowed by false schema' });
      return;
    }
    if (!schema || typeof schema !== 'object') return;

    // $ref (Draft 2020-12 allows sibling keywords alongside $ref)
    if (typeof schema.$ref === 'string') {
      const resolved = this.resolveRef(schema.$ref, rootDoc);
      if (!resolved.schema) {
        errors.push({ path: dataPath, message: `Unresolved $ref target: ${schema.$ref}` });
      } else {
        this._validateNode(resolved.schema, resolved.root, data, dataPath, errors);
      }
    }

    if (schema.type !== undefined && !matchesType(data, schema.type)) {
      errors.push({
        path: dataPath,
        message: `Expected type ${JSON.stringify(schema.type)}, got ${getJsonType(data)}`,
      });
      return; // Further type-specific checks are noisy once type mismatches
    }

    if (schema.const !== undefined && !deepEqual(data, schema.const)) {
      errors.push({
        path: dataPath,
        message: `Expected const ${JSON.stringify(schema.const)}, got ${JSON.stringify(data)}`,
      });
    }

    if (Array.isArray(schema.enum)) {
      const ok = schema.enum.some((v) => deepEqual(data, v));
      if (!ok) {
        errors.push({
          path: dataPath,
          message: `Value ${JSON.stringify(data)} not in enum ${JSON.stringify(schema.enum)}`,
        });
      }
    }

    // String constraints
    if (typeof data === 'string') {
      const len = Array.from(data).length;
      if (schema.minLength !== undefined && len < schema.minLength) {
        errors.push({ path: dataPath, message: `String length ${len} < minLength ${schema.minLength}` });
      }
      if (schema.maxLength !== undefined && len > schema.maxLength) {
        errors.push({ path: dataPath, message: `String length ${len} > maxLength ${schema.maxLength}` });
      }
      if (schema.pattern !== undefined) {
        const re = new RegExp(schema.pattern);
        if (!re.test(data)) {
          errors.push({ path: dataPath, message: `String "${data}" does not match pattern /${schema.pattern}/` });
        }
      }
      if (schema.format === 'date-time' && !ISO_DATETIME_RE.test(data)) {
        errors.push({ path: dataPath, message: `Invalid date-time format: "${data}"` });
      } else if (schema.format === 'hostname' && !HOSTNAME_RE.test(data)) {
        errors.push({ path: dataPath, message: `Invalid hostname format: "${data}"` });
      } else if (schema.format === 'uri') {
        try {
          new URL(data);
        } catch {
          errors.push({ path: dataPath, message: `Invalid URI format: "${data}"` });
        }
      }
    }

    // Number constraints
    if (typeof data === 'number') {
      if (schema.minimum !== undefined && data < schema.minimum) {
        errors.push({ path: dataPath, message: `Number ${data} < minimum ${schema.minimum}` });
      }
      if (schema.maximum !== undefined && data > schema.maximum) {
        errors.push({ path: dataPath, message: `Number ${data} > maximum ${schema.maximum}` });
      }
    }

    // Array constraints
    if (Array.isArray(data)) {
      if (schema.minItems !== undefined && data.length < schema.minItems) {
        errors.push({ path: dataPath, message: `Array length ${data.length} < minItems ${schema.minItems}` });
      }
      if (schema.maxItems !== undefined && data.length > schema.maxItems) {
        errors.push({ path: dataPath, message: `Array length ${data.length} > maxItems ${schema.maxItems}` });
      }
      if (schema.uniqueItems) {
        for (let i = 0; i < data.length; i++) {
          for (let j = i + 1; j < data.length; j++) {
            if (deepEqual(data[i], data[j])) {
              errors.push({ path: `${dataPath}[${j}]`, message: 'Duplicate item violates uniqueItems' });
              break;
            }
          }
        }
      }
      let startItemsIdx = 0;
      if (Array.isArray(schema.prefixItems)) {
        for (let i = 0; i < schema.prefixItems.length && i < data.length; i++) {
          this._validateNode(schema.prefixItems[i], rootDoc, data[i], `${dataPath}[${i}]`, errors);
        }
        startItemsIdx = schema.prefixItems.length;
      }
      if (schema.items !== undefined) {
        for (let i = startItemsIdx; i < data.length; i++) {
          this._validateNode(schema.items, rootDoc, data[i], `${dataPath}[${i}]`, errors);
        }
      }
    }

    // Object constraints
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const keys = Object.keys(data);
      if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
        errors.push({ path: dataPath, message: `Object has ${keys.length} properties < minProperties ${schema.minProperties}` });
      }
      if (schema.maxProperties !== undefined && keys.length > schema.maxProperties) {
        errors.push({ path: dataPath, message: `Object has ${keys.length} properties > maxProperties ${schema.maxProperties}` });
      }
      if (Array.isArray(schema.required)) {
        for (const reqKey of schema.required) {
          if (!Object.prototype.hasOwnProperty.call(data, reqKey)) {
            errors.push({ path: dataPath, message: `Missing required property "${reqKey}"` });
          }
        }
      }
      if (schema.propertyNames) {
        for (const k of keys) {
          this._validateNode(schema.propertyNames, rootDoc, k, `${dataPath}.${k}(key)`, errors);
        }
      }

      const props = schema.properties || {};
      const patProps = schema.patternProperties || {};
      const patEntries = Object.entries(patProps).map(([p, s]) => [new RegExp(p), s]);

      for (const k of keys) {
        let matched = false;
        if (Object.prototype.hasOwnProperty.call(props, k)) {
          matched = true;
          this._validateNode(props[k], rootDoc, data[k], `${dataPath}.${k}`, errors);
        }
        for (const [re, subSchema] of patEntries) {
          if (re.test(k)) {
            matched = true;
            this._validateNode(subSchema, rootDoc, data[k], `${dataPath}.${k}`, errors);
          }
        }
        if (!matched && schema.additionalProperties !== undefined) {
          if (schema.additionalProperties === false) {
            errors.push({ path: `${dataPath}.${k}`, message: `Unknown property "${k}" disallowed by additionalProperties: false` });
          } else if (typeof schema.additionalProperties === 'object') {
            this._validateNode(schema.additionalProperties, rootDoc, data[k], `${dataPath}.${k}`, errors);
          }
        }
      }
    }

    // Composition keywords
    if (Array.isArray(schema.allOf)) {
      for (const sub of schema.allOf) {
        this._validateNode(sub, rootDoc, data, dataPath, errors);
      }
    }

    if (Array.isArray(schema.anyOf)) {
      let anyPassed = false;
      for (const sub of schema.anyOf) {
        const subErrs = [];
        this._validateNode(sub, rootDoc, data, dataPath, subErrs);
        if (subErrs.length === 0) {
          anyPassed = true;
          break;
        }
      }
      if (!anyPassed) {
        errors.push({ path: dataPath, message: 'Value did not satisfy anyOf schemas' });
      }
    }

    if (Array.isArray(schema.oneOf)) {
      let passCount = 0;
      const allBranchErrors = [];
      for (const sub of schema.oneOf) {
        const subErrs = [];
        this._validateNode(sub, rootDoc, data, dataPath, subErrs);
        if (subErrs.length === 0) {
          passCount++;
        } else {
          allBranchErrors.push(subErrs);
        }
      }
      if (passCount !== 1) {
        const hint =
          passCount === 0 && allBranchErrors.length
            ? ` (closest branch: ${allBranchErrors.sort((a, b) => a.length - b.length)[0][0].message})`
            : '';
        errors.push({
          path: dataPath,
          message: `Value matched ${passCount} schemas in oneOf (expected exactly 1)${hint}`,
        });
      }
    }

    if (schema.not !== undefined) {
      const subErrs = [];
      this._validateNode(schema.not, rootDoc, data, dataPath, subErrs);
      if (subErrs.length === 0) {
        errors.push({ path: dataPath, message: 'Value must not match schema in "not"' });
      }
    }
  }
}

export function loadDefaultSchemaRegistry(repoRoot) {
  const schemasDir = path.join(repoRoot, 'schemas');
  return new SchemaRegistry().loadDirectory(schemasDir);
}
