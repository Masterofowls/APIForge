// The `pm` object of request scripts: a subset of Postman's, computed inside the sandbox.
const __input = JSON.parse(__payload);
const __out = { variables: {}, unset: [], headers: [], tests: [], console: [] };
const __text = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const __show = (args) => args.map((item) => String(__text(item))).join(' ');
const console = {
  log: (...args) => __out.console.length < 200 && __out.console.push(__show(args).slice(0, 2000)),
};
console.info = console.warn = console.error = console.debug = console.log;

const __values = Object.assign(Object.create(null), __input.variables);
const __store = {
  get: (name) => __values[name],
  has: (name) => name in __values,
  set(name, value) {
    __values[name] = String(__text(value));
    __out.variables[name] = __values[name];
  },
  unset(name) {
    delete __values[name];
    delete __out.variables[name];
    __out.unset.push(String(name));
  },
};

function __equal(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => __equal(a[key], b[key]));
}

function __expect(actual, negated) {
  const check = (passed, what) => {
    if (passed === negated) {
      throw new Error(`expected ${__text(actual)} ${negated ? 'not ' : ''}to ${what}`);
    }
    return chain;
  };
  const chain = {
    equal: (other) => check(actual === other, `equal ${__text(other)}`),
    eql: (other) => check(__equal(actual, other), `deeply equal ${__text(other)}`),
    include: (part) => check(actual != null && actual.includes(part), `include ${__text(part)}`),
    property: (name, value) =>
      check(
        actual != null && name in Object(actual) && (value === undefined || actual[name] === value),
        `have property ${name}`,
      ),
    above: (limit) => check(actual > limit, `be above ${limit}`),
    below: (limit) => check(actual < limit, `be below ${limit}`),
    a: (type) =>
      check((Array.isArray(actual) ? 'array' : actual === null ? 'null' : typeof actual) === type, `be a ${type}`),
    length: (size) => check(actual != null && actual.length === size, `have length ${size}`),
    oneOf: (list) => check(list.includes(actual), `be one of ${__text(list)}`),
    match: (pattern) => check(pattern.test(actual), `match ${pattern}`),
  };
  chain.an = chain.a;
  chain.contain = chain.include;
  for (const word of ['to', 'be', 'been', 'have', 'has', 'and', 'that', 'is', 'deep', 'with']) {
    Object.defineProperty(chain, word, { get: () => chain });
  }
  Object.defineProperty(chain, 'not', { get: () => __expect(actual, !negated) });
  for (const [word, test] of [
    ['ok', () => Boolean(actual)],
    ['true', () => actual === true],
    ['false', () => actual === false],
    ['null', () => actual === null],
    ['undefined', () => actual === undefined],
    ['exist', () => actual != null],
    ['empty', () => actual != null && Object.keys(actual).length === 0],
  ]) {
    Object.defineProperty(chain, word, { get: () => check(test(), `be ${word}`) });
  }
  return chain;
}

const __headers = (pairs) => ({
  get(name) {
    const found = pairs.find(([key]) => key.toLowerCase() === String(name).toLowerCase());
    return found && found[1];
  },
  has(name) {
    return this.get(name) !== undefined;
  },
});

const pm = {
  environment: __store,
  variables: __store,
  collectionVariables: __store,
  iterationData: { get: (name) => __input.data[name], toObject: () => ({ ...__input.data }) },
  expect: (actual) => __expect(actual, false),
  test(name, body) {
    try {
      body();
      __out.tests.push({ name: String(name), passed: true, message: null });
    } catch (error) {
      __out.tests.push({ name: String(name), passed: false, message: String(error.message || error) });
    }
  },
  request: {
    method: __input.request.method,
    url: __input.request.url,
    headers: {
      add: (item) => __out.headers.push([String(item.key), String(item.value)]),
      upsert: (item) => __out.headers.push([String(item.key), String(item.value)]),
    },
  },
};

if (__input.response) {
  const response = __input.response;
  pm.response = {
    code: response.status,
    status: response.reason,
    responseTime: response.duration,
    headers: __headers(response.headers),
    text: () => response.body,
    json: () => JSON.parse(response.body),
    to: {
      have: {
        status: (code) => __expect(response.status, false).equal(code),
        header: (name) => __expect(__headers(response.headers).has(name), false).true,
      },
    },
  };
}
