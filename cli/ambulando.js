#!/usr/bin/env bun
// @bun
var __defProp = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};
var __esm = (fn, res, err) => () => {
  if (fn)
    try {
      res = fn(fn = 0);
    } catch (e) {
      err = [e];
    }
  if (err)
    throw err[0];
  return res;
};

// node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function anumber(n, title = "") {
  if (!Number.isSafeInteger(n) || n < 0) {
    const prefix = title && `"${title}" `;
    throw new Error(`${prefix}expected integer >= 0, got ${n}`);
  }
}
function abytes(value, length, title = "") {
  const bytes = isBytes(value);
  const len = value?.length;
  const needsLen = length !== undefined;
  if (!bytes || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new Error("Hash must wrapped by utils.createHasher");
  anumber(h.outputLen);
  anumber(h.blockLen);
}
function aexists(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished)
    throw new Error("Hash#digest() has already been called");
}
function aoutput(out, instance) {
  abytes(out, undefined, "digestInto() output");
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error('"digestInto() output" expected to be of length >=' + min);
  }
}
function clean(...arrays) {
  for (let i = 0;i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr(word, shift) {
  return word << 32 - shift | word >>> shift;
}
function bytesToHex(bytes) {
  abytes(bytes);
  if (hasHexBuiltin)
    return bytes.toHex();
  let hex = "";
  for (let i = 0;i < bytes.length; i++) {
    hex += hexes[bytes[i]];
  }
  return hex;
}
function asciiToBase16(ch) {
  if (ch >= asciis._0 && ch <= asciis._9)
    return ch - asciis._0;
  if (ch >= asciis.A && ch <= asciis.F)
    return ch - (asciis.A - 10);
  if (ch >= asciis.a && ch <= asciis.f)
    return ch - (asciis.a - 10);
  return;
}
function hexToBytes(hex) {
  if (typeof hex !== "string")
    throw new Error("hex string expected, got " + typeof hex);
  if (hasHexBuiltin)
    return Uint8Array.fromHex(hex);
  const hl = hex.length;
  const al = hl / 2;
  if (hl % 2)
    throw new Error("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0;ai < al; ai++, hi += 2) {
    const n1 = asciiToBase16(hex.charCodeAt(hi));
    const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
    if (n1 === undefined || n2 === undefined) {
      const char = hex[hi] + hex[hi + 1];
      throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0;i < arrays.length; i++) {
    const a = arrays[i];
    abytes(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0;i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function createHasher(hashCons, info = {}) {
  const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
  const tmp = hashCons(undefined);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function randomBytes(bytesLength = 32) {
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var hasHexBuiltin, hexes, asciis, oidNist = (suffix) => ({
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
});
var init_utils = __esm(() => {
  /*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  hasHexBuiltin = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function")();
  hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  asciis = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
});

// node_modules/@noble/hashes/_md.js
function Chi(a, b, c) {
  return a & b ^ ~a & c;
}
function Maj(a, b, c) {
  return a & b ^ a & c ^ b & c;
}

class HashMD {
  blockLen;
  outputLen;
  padOffset;
  isLE;
  buffer;
  view;
  finished = false;
  length = 0;
  pos = 0;
  destroyed = false;
  constructor(blockLen, outputLen, padOffset, isLE) {
    this.blockLen = blockLen;
    this.outputLen = outputLen;
    this.padOffset = padOffset;
    this.isLE = isLE;
    this.buffer = new Uint8Array(blockLen);
    this.view = createView(this.buffer);
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { view, buffer, blockLen } = this;
    const len = data.length;
    for (let pos = 0;pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        const dataView = createView(data);
        for (;blockLen <= len - pos; pos += blockLen)
          this.process(dataView, pos);
        continue;
      }
      buffer.set(data.subarray(pos, pos + take), this.pos);
      this.pos += take;
      pos += take;
      if (this.pos === blockLen) {
        this.process(view, 0);
        this.pos = 0;
      }
    }
    this.length += data.length;
    this.roundClean();
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const { buffer, view, blockLen, isLE } = this;
    let { pos } = this;
    buffer[pos++] = 128;
    clean(this.buffer.subarray(pos));
    if (this.padOffset > blockLen - pos) {
      this.process(view, 0);
      pos = 0;
    }
    for (let i = pos;i < blockLen; i++)
      buffer[i] = 0;
    view.setBigUint64(blockLen - 8, BigInt(this.length * 8), isLE);
    this.process(view, 0);
    const oview = createView(out);
    const len = this.outputLen;
    if (len % 4)
      throw new Error("_sha2: outputLen must be aligned to 32bit");
    const outLen = len / 4;
    const state = this.get();
    if (outLen > state.length)
      throw new Error("_sha2: outputLen bigger than state");
    for (let i = 0;i < outLen; i++)
      oview.setUint32(4 * i, state[i], isLE);
  }
  digest() {
    const { buffer, outputLen } = this;
    this.digestInto(buffer);
    const res = buffer.slice(0, outputLen);
    this.destroy();
    return res;
  }
  _cloneInto(to) {
    to ||= new this.constructor;
    to.set(...this.get());
    const { blockLen, buffer, length, finished, destroyed, pos } = this;
    to.destroyed = destroyed;
    to.finished = finished;
    to.length = length;
    to.pos = pos;
    if (length % blockLen)
      to.buffer.set(buffer);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
}
var SHA256_IV;
var init__md = __esm(() => {
  init_utils();
  SHA256_IV = /* @__PURE__ */ Uint32Array.from([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);
});

// node_modules/@noble/hashes/sha2.js
var SHA256_K, SHA256_W, SHA2_32B, _SHA256, sha256;
var init_sha2 = __esm(() => {
  init__md();
  init_utils();
  SHA256_K = /* @__PURE__ */ Uint32Array.from([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  SHA256_W = /* @__PURE__ */ new Uint32Array(64);
  SHA2_32B = class SHA2_32B extends HashMD {
    constructor(outputLen) {
      super(64, outputLen, 8, false);
    }
    get() {
      const { A, B, C, D, E, F, G, H } = this;
      return [A, B, C, D, E, F, G, H];
    }
    set(A, B, C, D, E, F, G, H) {
      this.A = A | 0;
      this.B = B | 0;
      this.C = C | 0;
      this.D = D | 0;
      this.E = E | 0;
      this.F = F | 0;
      this.G = G | 0;
      this.H = H | 0;
    }
    process(view, offset) {
      for (let i = 0;i < 16; i++, offset += 4)
        SHA256_W[i] = view.getUint32(offset, false);
      for (let i = 16;i < 64; i++) {
        const W15 = SHA256_W[i - 15];
        const W2 = SHA256_W[i - 2];
        const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
        const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
        SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
      }
      let { A, B, C, D, E, F, G, H } = this;
      for (let i = 0;i < 64; i++) {
        const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
        const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
        const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
        const T2 = sigma0 + Maj(A, B, C) | 0;
        H = G;
        G = F;
        F = E;
        E = D + T1 | 0;
        D = C;
        C = B;
        B = A;
        A = T1 + T2 | 0;
      }
      A = A + this.A | 0;
      B = B + this.B | 0;
      C = C + this.C | 0;
      D = D + this.D | 0;
      E = E + this.E | 0;
      F = F + this.F | 0;
      G = G + this.G | 0;
      H = H + this.H | 0;
      this.set(A, B, C, D, E, F, G, H);
    }
    roundClean() {
      clean(SHA256_W);
    }
    destroy() {
      this.set(0, 0, 0, 0, 0, 0, 0, 0);
      clean(this.buffer);
    }
  };
  _SHA256 = class _SHA256 extends SHA2_32B {
    A = SHA256_IV[0] | 0;
    B = SHA256_IV[1] | 0;
    C = SHA256_IV[2] | 0;
    D = SHA256_IV[3] | 0;
    E = SHA256_IV[4] | 0;
    F = SHA256_IV[5] | 0;
    G = SHA256_IV[6] | 0;
    H = SHA256_IV[7] | 0;
    constructor() {
      super(32);
    }
  };
  sha256 = /* @__PURE__ */ createHasher(() => new _SHA256, /* @__PURE__ */ oidNist(1));
});

// node_modules/@noble/curves/utils.js
function abool(value, title = "") {
  if (typeof value !== "boolean") {
    const prefix = title && `"${title}" `;
    throw new Error(prefix + "expected boolean, got type=" + typeof value);
  }
  return value;
}
function abignumber(n) {
  if (typeof n === "bigint") {
    if (!isPosBig(n))
      throw new Error("positive bigint expected, got " + n);
  } else
    anumber(n);
  return n;
}
function numberToHexUnpadded(num) {
  const hex = abignumber(num).toString(16);
  return hex.length & 1 ? "0" + hex : hex;
}
function hexToNumber(hex) {
  if (typeof hex !== "string")
    throw new Error("hex string expected, got " + typeof hex);
  return hex === "" ? _0n : BigInt("0x" + hex);
}
function bytesToNumberBE(bytes) {
  return hexToNumber(bytesToHex(bytes));
}
function bytesToNumberLE(bytes) {
  return hexToNumber(bytesToHex(copyBytes(abytes(bytes)).reverse()));
}
function numberToBytesBE(n, len) {
  anumber(len);
  n = abignumber(n);
  const res = hexToBytes(n.toString(16).padStart(len * 2, "0"));
  if (res.length !== len)
    throw new Error("number too large");
  return res;
}
function numberToBytesLE(n, len) {
  return numberToBytesBE(n, len).reverse();
}
function copyBytes(bytes) {
  return Uint8Array.from(bytes);
}
function asciiToBytes(ascii) {
  return Uint8Array.from(ascii, (c, i) => {
    const charCode = c.charCodeAt(0);
    if (c.length !== 1 || charCode > 127) {
      throw new Error(`string contains non-ASCII character "${ascii[i]}" with code ${charCode} at position ${i}`);
    }
    return charCode;
  });
}
function inRange(n, min, max) {
  return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
function aInRange(title, n, min, max) {
  if (!inRange(n, min, max))
    throw new Error("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
function bitLen(n) {
  let len;
  for (len = 0;n > _0n; n >>= _1n, len += 1)
    ;
  return len;
}
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
  anumber(hashLen, "hashLen");
  anumber(qByteLen, "qByteLen");
  if (typeof hmacFn !== "function")
    throw new Error("hmacFn must be a function");
  const u8n = (len) => new Uint8Array(len);
  const NULL = Uint8Array.of();
  const byte0 = Uint8Array.of(0);
  const byte1 = Uint8Array.of(1);
  const _maxDrbgIters = 1000;
  let v = u8n(hashLen);
  let k = u8n(hashLen);
  let i = 0;
  const reset = () => {
    v.fill(1);
    k.fill(0);
    i = 0;
  };
  const h = (...msgs) => hmacFn(k, concatBytes(v, ...msgs));
  const reseed = (seed = NULL) => {
    k = h(byte0, seed);
    v = h();
    if (seed.length === 0)
      return;
    k = h(byte1, seed);
    v = h();
  };
  const gen = () => {
    if (i++ >= _maxDrbgIters)
      throw new Error("drbg: tried max amount of iterations");
    let len = 0;
    const out = [];
    while (len < qByteLen) {
      v = h();
      const sl = v.slice();
      out.push(sl);
      len += v.length;
    }
    return concatBytes(...out);
  };
  const genUntil = (seed, pred) => {
    reset();
    reseed(seed);
    let res = undefined;
    while (!(res = pred(gen())))
      reseed();
    reset();
    return res;
  };
  return genUntil;
}
function validateObject(object, fields = {}, optFields = {}) {
  if (!object || typeof object !== "object")
    throw new Error("expected valid options object");
  function checkField(fieldName, expectedType, isOpt) {
    const val = object[fieldName];
    if (isOpt && val === undefined)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new Error(`param "${fieldName}" is invalid: expected ${expectedType}, got ${current}`);
  }
  const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
  iter(fields, false);
  iter(optFields, true);
}
function memoized(fn) {
  const map = new WeakMap;
  return (arg, ...args) => {
    const val = map.get(arg);
    if (val !== undefined)
      return val;
    const computed = fn(arg, ...args);
    map.set(arg, computed);
    return computed;
  };
}
var _0n, _1n, isPosBig = (n) => typeof n === "bigint" && _0n <= n, bitMask = (n) => (_1n << BigInt(n)) - _1n;
var init_utils2 = __esm(() => {
  init_utils();
  init_utils();
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  _0n = /* @__PURE__ */ BigInt(0);
  _1n = /* @__PURE__ */ BigInt(1);
});

// node_modules/@noble/curves/abstract/modular.js
function mod(a, b) {
  const result = a % b;
  return result >= _0n2 ? result : b + result;
}
function pow2(x, power, modulo) {
  let res = x;
  while (power-- > _0n2) {
    res *= res;
    res %= modulo;
  }
  return res;
}
function invert(number, modulo) {
  if (number === _0n2)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _0n2)
    throw new Error("invert: expected positive modulus, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = _0n2, y = _1n2, u = _1n2, v = _0n2;
  while (a !== _0n2) {
    const q = b / a;
    const r = b % a;
    const m = x - u * q;
    const n = y - v * q;
    b = a, a = r, x = u, y = v, u = m, v = n;
  }
  const gcd = b;
  if (gcd !== _1n2)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
}
function assertIsSquare(Fp, root, n) {
  if (!Fp.eql(Fp.sqr(root), n))
    throw new Error("Cannot find square root");
}
function sqrt3mod4(Fp, n) {
  const p1div4 = (Fp.ORDER + _1n2) / _4n;
  const root = Fp.pow(n, p1div4);
  assertIsSquare(Fp, root, n);
  return root;
}
function sqrt5mod8(Fp, n) {
  const p5div8 = (Fp.ORDER - _5n) / _8n;
  const n2 = Fp.mul(n, _2n);
  const v = Fp.pow(n2, p5div8);
  const nv = Fp.mul(n, v);
  const i = Fp.mul(Fp.mul(nv, _2n), v);
  const root = Fp.mul(nv, Fp.sub(i, Fp.ONE));
  assertIsSquare(Fp, root, n);
  return root;
}
function sqrt9mod16(P) {
  const Fp_ = Field(P);
  const tn = tonelliShanks(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n) / _16n;
  return (Fp, n) => {
    let tv1 = Fp.pow(n, c4);
    let tv2 = Fp.mul(tv1, c1);
    const tv3 = Fp.mul(tv1, c2);
    const tv4 = Fp.mul(tv1, c3);
    const e1 = Fp.eql(Fp.sqr(tv2), n);
    const e2 = Fp.eql(Fp.sqr(tv3), n);
    tv1 = Fp.cmov(tv1, tv2, e1);
    tv2 = Fp.cmov(tv4, tv3, e2);
    const e3 = Fp.eql(Fp.sqr(tv2), n);
    const root = Fp.cmov(tv1, tv2, e3);
    assertIsSquare(Fp, root, n);
    return root;
  };
}
function tonelliShanks(P) {
  if (P < _3n)
    throw new Error("sqrt is not defined for small field");
  let Q = P - _1n2;
  let S = 0;
  while (Q % _2n === _0n2) {
    Q /= _2n;
    S++;
  }
  let Z = _2n;
  const _Fp = Field(P);
  while (FpLegendre(_Fp, Z) === 1) {
    if (Z++ > 1000)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod4;
  let cc = _Fp.pow(Z, Q);
  const Q1div2 = (Q + _1n2) / _2n;
  return function tonelliSlow(Fp, n) {
    if (Fp.is0(n))
      return n;
    if (FpLegendre(Fp, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c = Fp.mul(Fp.ONE, cc);
    let t = Fp.pow(n, Q);
    let R = Fp.pow(n, Q1div2);
    while (!Fp.eql(t, Fp.ONE)) {
      if (Fp.is0(t))
        return Fp.ZERO;
      let i = 1;
      let t_tmp = Fp.sqr(t);
      while (!Fp.eql(t_tmp, Fp.ONE)) {
        i++;
        t_tmp = Fp.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n2 << BigInt(M - i - 1);
      const b = Fp.pow(c, exponent);
      M = i;
      c = Fp.sqr(b);
      t = Fp.mul(t, c);
      R = Fp.mul(R, b);
    }
    return R;
  };
}
function FpSqrt(P) {
  if (P % _4n === _3n)
    return sqrt3mod4;
  if (P % _8n === _5n)
    return sqrt5mod8;
  if (P % _16n === _9n)
    return sqrt9mod16(P);
  return tonelliShanks(P);
}
function validateField(field) {
  const initial = {
    ORDER: "bigint",
    BYTES: "number",
    BITS: "number"
  };
  const opts = FIELD_FIELDS.reduce((map, val) => {
    map[val] = "function";
    return map;
  }, initial);
  validateObject(field, opts);
  return field;
}
function FpPow(Fp, num, power) {
  if (power < _0n2)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n2)
    return Fp.ONE;
  if (power === _1n2)
    return num;
  let p = Fp.ONE;
  let d = num;
  while (power > _0n2) {
    if (power & _1n2)
      p = Fp.mul(p, d);
    d = Fp.sqr(d);
    power >>= _1n2;
  }
  return p;
}
function FpInvertBatch(Fp, nums, passZero = false) {
  const inverted = new Array(nums.length).fill(passZero ? Fp.ZERO : undefined);
  const multipliedAcc = nums.reduce((acc, num, i) => {
    if (Fp.is0(num))
      return acc;
    inverted[i] = acc;
    return Fp.mul(acc, num);
  }, Fp.ONE);
  const invertedAcc = Fp.inv(multipliedAcc);
  nums.reduceRight((acc, num, i) => {
    if (Fp.is0(num))
      return acc;
    inverted[i] = Fp.mul(acc, inverted[i]);
    return Fp.mul(acc, num);
  }, invertedAcc);
  return inverted;
}
function FpLegendre(Fp, n) {
  const p1mod2 = (Fp.ORDER - _1n2) / _2n;
  const powered = Fp.pow(n, p1mod2);
  const yes = Fp.eql(powered, Fp.ONE);
  const zero = Fp.eql(powered, Fp.ZERO);
  const no = Fp.eql(powered, Fp.neg(Fp.ONE));
  if (!yes && !zero && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero ? 0 : -1;
}
function nLength(n, nBitLength) {
  if (nBitLength !== undefined)
    anumber(nBitLength);
  const _nBitLength = nBitLength !== undefined ? nBitLength : n.toString(2).length;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}

class _Field {
  ORDER;
  BITS;
  BYTES;
  isLE;
  ZERO = _0n2;
  ONE = _1n2;
  _lengths;
  _sqrt;
  _mod;
  constructor(ORDER, opts = {}) {
    if (ORDER <= _0n2)
      throw new Error("invalid field: expected ORDER > 0, got " + ORDER);
    let _nbitLength = undefined;
    this.isLE = false;
    if (opts != null && typeof opts === "object") {
      if (typeof opts.BITS === "number")
        _nbitLength = opts.BITS;
      if (typeof opts.sqrt === "function")
        this.sqrt = opts.sqrt;
      if (typeof opts.isLE === "boolean")
        this.isLE = opts.isLE;
      if (opts.allowedLengths)
        this._lengths = opts.allowedLengths?.slice();
      if (typeof opts.modFromBytes === "boolean")
        this._mod = opts.modFromBytes;
    }
    const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
    if (nByteLength > 2048)
      throw new Error("invalid field: expected ORDER of <= 2048 bytes");
    this.ORDER = ORDER;
    this.BITS = nBitLength;
    this.BYTES = nByteLength;
    this._sqrt = undefined;
    Object.preventExtensions(this);
  }
  create(num) {
    return mod(num, this.ORDER);
  }
  isValid(num) {
    if (typeof num !== "bigint")
      throw new Error("invalid field element: expected bigint, got " + typeof num);
    return _0n2 <= num && num < this.ORDER;
  }
  is0(num) {
    return num === _0n2;
  }
  isValidNot0(num) {
    return !this.is0(num) && this.isValid(num);
  }
  isOdd(num) {
    return (num & _1n2) === _1n2;
  }
  neg(num) {
    return mod(-num, this.ORDER);
  }
  eql(lhs, rhs) {
    return lhs === rhs;
  }
  sqr(num) {
    return mod(num * num, this.ORDER);
  }
  add(lhs, rhs) {
    return mod(lhs + rhs, this.ORDER);
  }
  sub(lhs, rhs) {
    return mod(lhs - rhs, this.ORDER);
  }
  mul(lhs, rhs) {
    return mod(lhs * rhs, this.ORDER);
  }
  pow(num, power) {
    return FpPow(this, num, power);
  }
  div(lhs, rhs) {
    return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
  }
  sqrN(num) {
    return num * num;
  }
  addN(lhs, rhs) {
    return lhs + rhs;
  }
  subN(lhs, rhs) {
    return lhs - rhs;
  }
  mulN(lhs, rhs) {
    return lhs * rhs;
  }
  inv(num) {
    return invert(num, this.ORDER);
  }
  sqrt(num) {
    if (!this._sqrt)
      this._sqrt = FpSqrt(this.ORDER);
    return this._sqrt(this, num);
  }
  toBytes(num) {
    return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
  }
  fromBytes(bytes, skipValidation = false) {
    abytes(bytes);
    const { _lengths: allowedLengths, BYTES, isLE, ORDER, _mod: modFromBytes } = this;
    if (allowedLengths) {
      if (!allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
        throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
      }
      const padded = new Uint8Array(BYTES);
      padded.set(bytes, isLE ? 0 : padded.length - bytes.length);
      bytes = padded;
    }
    if (bytes.length !== BYTES)
      throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
    let scalar = isLE ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
    if (modFromBytes)
      scalar = mod(scalar, ORDER);
    if (!skipValidation) {
      if (!this.isValid(scalar))
        throw new Error("invalid field element: outside of range 0..ORDER");
    }
    return scalar;
  }
  invertBatch(lst) {
    return FpInvertBatch(this, lst);
  }
  cmov(a, b, condition) {
    return condition ? b : a;
  }
}
function Field(ORDER, opts = {}) {
  return new _Field(ORDER, opts);
}
function getFieldBytesLength(fieldOrder) {
  if (typeof fieldOrder !== "bigint")
    throw new Error("field order must be bigint");
  const bitLength = fieldOrder.toString(2).length;
  return Math.ceil(bitLength / 8);
}
function getMinHashLength(fieldOrder) {
  const length = getFieldBytesLength(fieldOrder);
  return length + Math.ceil(length / 2);
}
function mapHashToField(key, fieldOrder, isLE = false) {
  abytes(key);
  const len = key.length;
  const fieldLen = getFieldBytesLength(fieldOrder);
  const minLen = getMinHashLength(fieldOrder);
  if (len < 16 || len < minLen || len > 1024)
    throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
  const num = isLE ? bytesToNumberLE(key) : bytesToNumberBE(key);
  const reduced = mod(num, fieldOrder - _1n2) + _1n2;
  return isLE ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
}
var _0n2, _1n2, _2n, _3n, _4n, _5n, _7n, _8n, _9n, _16n, FIELD_FIELDS;
var init_modular = __esm(() => {
  init_utils2();
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  _0n2 = /* @__PURE__ */ BigInt(0);
  _1n2 = /* @__PURE__ */ BigInt(1);
  _2n = /* @__PURE__ */ BigInt(2);
  _3n = /* @__PURE__ */ BigInt(3);
  _4n = /* @__PURE__ */ BigInt(4);
  _5n = /* @__PURE__ */ BigInt(5);
  _7n = /* @__PURE__ */ BigInt(7);
  _8n = /* @__PURE__ */ BigInt(8);
  _9n = /* @__PURE__ */ BigInt(9);
  _16n = /* @__PURE__ */ BigInt(16);
  FIELD_FIELDS = [
    "create",
    "isValid",
    "is0",
    "neg",
    "inv",
    "sqrt",
    "sqr",
    "eql",
    "add",
    "sub",
    "mul",
    "pow",
    "div",
    "addN",
    "subN",
    "mulN",
    "sqrN"
  ];
});

// node_modules/@noble/curves/abstract/curve.js
function negateCt(condition, item) {
  const neg = item.negate();
  return condition ? neg : item;
}
function normalizeZ(c, points) {
  const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW(W, bits) {
  if (!Number.isSafeInteger(W) || W <= 0 || W > bits)
    throw new Error("invalid window size, expected [1.." + bits + "], got W=" + W);
}
function calcWOpts(W, scalarBits) {
  validateW(W, scalarBits);
  const windows = Math.ceil(scalarBits / W) + 1;
  const windowSize = 2 ** (W - 1);
  const maxNumber = 2 ** W;
  const mask = bitMask(W);
  const shiftBy = BigInt(W);
  return { windows, windowSize, mask, maxNumber, shiftBy };
}
function calcOffsets(n, window, wOpts) {
  const { windowSize, mask, maxNumber, shiftBy } = wOpts;
  let wbits = Number(n & mask);
  let nextN = n >> shiftBy;
  if (wbits > windowSize) {
    wbits -= maxNumber;
    nextN += _1n3;
  }
  const offsetStart = window * windowSize;
  const offset = offsetStart + Math.abs(wbits) - 1;
  const isZero = wbits === 0;
  const isNeg = wbits < 0;
  const isNegF = window % 2 !== 0;
  const offsetF = offsetStart;
  return { nextN, offset, isZero, isNeg, isNegF, offsetF };
}
function getW(P) {
  return pointWindowSizes.get(P) || 1;
}
function assert0(n) {
  if (n !== _0n3)
    throw new Error("invalid wNAF");
}

class wNAF {
  BASE;
  ZERO;
  Fn;
  bits;
  constructor(Point, bits) {
    this.BASE = Point.BASE;
    this.ZERO = Point.ZERO;
    this.Fn = Point.Fn;
    this.bits = bits;
  }
  _unsafeLadder(elm, n, p = this.ZERO) {
    let d = elm;
    while (n > _0n3) {
      if (n & _1n3)
        p = p.add(d);
      d = d.double();
      n >>= _1n3;
    }
    return p;
  }
  precomputeWindow(point, W) {
    const { windows, windowSize } = calcWOpts(W, this.bits);
    const points = [];
    let p = point;
    let base = p;
    for (let window = 0;window < windows; window++) {
      base = p;
      points.push(base);
      for (let i = 1;i < windowSize; i++) {
        base = base.add(p);
        points.push(base);
      }
      p = base.double();
    }
    return points;
  }
  wNAF(W, precomputes, n) {
    if (!this.Fn.isValid(n))
      throw new Error("invalid scalar");
    let p = this.ZERO;
    let f = this.BASE;
    const wo = calcWOpts(W, this.bits);
    for (let window = 0;window < wo.windows; window++) {
      const { nextN, offset, isZero, isNeg, isNegF, offsetF } = calcOffsets(n, window, wo);
      n = nextN;
      if (isZero) {
        f = f.add(negateCt(isNegF, precomputes[offsetF]));
      } else {
        p = p.add(negateCt(isNeg, precomputes[offset]));
      }
    }
    assert0(n);
    return { p, f };
  }
  wNAFUnsafe(W, precomputes, n, acc = this.ZERO) {
    const wo = calcWOpts(W, this.bits);
    for (let window = 0;window < wo.windows; window++) {
      if (n === _0n3)
        break;
      const { nextN, offset, isZero, isNeg } = calcOffsets(n, window, wo);
      n = nextN;
      if (isZero) {
        continue;
      } else {
        const item = precomputes[offset];
        acc = acc.add(isNeg ? item.negate() : item);
      }
    }
    assert0(n);
    return acc;
  }
  getPrecomputes(W, point, transform) {
    let comp = pointPrecomputes.get(point);
    if (!comp) {
      comp = this.precomputeWindow(point, W);
      if (W !== 1) {
        if (typeof transform === "function")
          comp = transform(comp);
        pointPrecomputes.set(point, comp);
      }
    }
    return comp;
  }
  cached(point, scalar, transform) {
    const W = getW(point);
    return this.wNAF(W, this.getPrecomputes(W, point, transform), scalar);
  }
  unsafe(point, scalar, transform, prev) {
    const W = getW(point);
    if (W === 1)
      return this._unsafeLadder(point, scalar, prev);
    return this.wNAFUnsafe(W, this.getPrecomputes(W, point, transform), scalar, prev);
  }
  createCache(P, W) {
    validateW(W, this.bits);
    pointWindowSizes.set(P, W);
    pointPrecomputes.delete(P);
  }
  hasCache(elm) {
    return getW(elm) !== 1;
  }
}
function mulEndoUnsafe(Point, point, k1, k2) {
  let acc = point;
  let p1 = Point.ZERO;
  let p2 = Point.ZERO;
  while (k1 > _0n3 || k2 > _0n3) {
    if (k1 & _1n3)
      p1 = p1.add(acc);
    if (k2 & _1n3)
      p2 = p2.add(acc);
    acc = acc.double();
    k1 >>= _1n3;
    k2 >>= _1n3;
  }
  return { p1, p2 };
}
function createField(order, field, isLE) {
  if (field) {
    if (field.ORDER !== order)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField(field);
    return field;
  } else {
    return Field(order, { isLE });
  }
}
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (FpFnLE === undefined)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  for (const p of ["p", "n", "h"]) {
    const val = CURVE[p];
    if (!(typeof val === "bigint" && val > _0n3))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp = createField(CURVE.p, curveOpts.Fp, FpFnLE);
  const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
  const _b = type === "weierstrass" ? "b" : "d";
  const params = ["Gx", "Gy", "a", _b];
  for (const p of params) {
    if (!Fp.isValid(CURVE[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze(Object.assign({}, CURVE));
  return { CURVE, Fp, Fn };
}
function createKeygen(randomSecretKey, getPublicKey) {
  return function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  };
}
var _0n3, _1n3, pointPrecomputes, pointWindowSizes;
var init_curve = __esm(() => {
  init_utils2();
  init_modular();
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  _0n3 = /* @__PURE__ */ BigInt(0);
  _1n3 = /* @__PURE__ */ BigInt(1);
  pointPrecomputes = new WeakMap;
  pointWindowSizes = new WeakMap;
});

// node_modules/@noble/hashes/hmac.js
class _HMAC {
  oHash;
  iHash;
  blockLen;
  outputLen;
  finished = false;
  destroyed = false;
  constructor(hash, key) {
    ahash(hash);
    abytes(key, undefined, "key");
    this.iHash = hash.create();
    if (typeof this.iHash.update !== "function")
      throw new Error("Expected instance of class which extends utils.Hash");
    this.blockLen = this.iHash.blockLen;
    this.outputLen = this.iHash.outputLen;
    const blockLen = this.blockLen;
    const pad = new Uint8Array(blockLen);
    pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
    for (let i = 0;i < pad.length; i++)
      pad[i] ^= 54;
    this.iHash.update(pad);
    this.oHash = hash.create();
    for (let i = 0;i < pad.length; i++)
      pad[i] ^= 54 ^ 92;
    this.oHash.update(pad);
    clean(pad);
  }
  update(buf) {
    aexists(this);
    this.iHash.update(buf);
    return this;
  }
  digestInto(out) {
    aexists(this);
    abytes(out, this.outputLen, "output");
    this.finished = true;
    this.iHash.digestInto(out);
    this.oHash.update(out);
    this.oHash.digestInto(out);
    this.destroy();
  }
  digest() {
    const out = new Uint8Array(this.oHash.outputLen);
    this.digestInto(out);
    return out;
  }
  _cloneInto(to) {
    to ||= Object.create(Object.getPrototypeOf(this), {});
    const { oHash, iHash, finished, destroyed, blockLen, outputLen } = this;
    to = to;
    to.finished = finished;
    to.destroyed = destroyed;
    to.blockLen = blockLen;
    to.outputLen = outputLen;
    to.oHash = oHash._cloneInto(to.oHash);
    to.iHash = iHash._cloneInto(to.iHash);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
  destroy() {
    this.destroyed = true;
    this.oHash.destroy();
    this.iHash.destroy();
  }
}
var hmac = (hash, key, message) => new _HMAC(hash, key).update(message).digest();
var init_hmac = __esm(() => {
  init_utils();
  hmac.create = (hash, key) => new _HMAC(hash, key);
});

// node_modules/@noble/curves/abstract/weierstrass.js
function _splitEndoScalar(k, basis, n) {
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n4;
  const k2neg = k2 < _0n4;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n4;
  if (k1 < _0n4 || k1 >= MAX_NUM || k2 < _0n4 || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed, k=" + k);
  }
  return { k1neg, k1, k2neg, k2 };
}
function validateSigFormat(format) {
  if (!["compact", "recovered", "der"].includes(format))
    throw new Error('Signature format must be "compact", "recovered", or "der"');
  return format;
}
function validateSigOpts(opts, def) {
  const optsn = {};
  for (let optName of Object.keys(def)) {
    optsn[optName] = opts[optName] === undefined ? def[optName] : opts[optName];
  }
  abool(optsn.lowS, "lowS");
  abool(optsn.prehash, "prehash");
  if (optsn.format !== undefined)
    validateSigFormat(optsn.format);
  return optsn;
}
function weierstrass(params, extraOpts = {}) {
  const validated = createCurveFields("weierstrass", params, extraOpts);
  const { Fp, Fn } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor, n: CURVE_ORDER } = CURVE;
  validateObject(extraOpts, {}, {
    allowInfinityPoint: "boolean",
    clearCofactor: "function",
    isTorsionFree: "function",
    fromBytes: "function",
    toBytes: "function",
    endo: "object"
  });
  const { endo } = extraOpts;
  if (endo) {
    if (!Fp.is0(CURVE.a) || typeof endo.beta !== "bigint" || !Array.isArray(endo.basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
  }
  const lengths = getWLengths(Fp, Fn);
  function assertCompressionIsSupported() {
    if (!Fp.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  function pointToBytes(_c, point, isCompressed) {
    const { x, y } = point.toAffine();
    const bx = Fp.toBytes(x);
    abool(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp.isOdd(y);
      return concatBytes(pprefix(hasEvenY), bx);
    } else {
      return concatBytes(Uint8Array.of(4), bx, Fp.toBytes(y));
    }
  }
  function pointFromBytes(bytes) {
    abytes(bytes, undefined, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length = bytes.length;
    const head = bytes[0];
    const tail = bytes.subarray(1);
    if (length === comp && (head === 2 || head === 3)) {
      const x = Fp.fromBytes(tail);
      if (!Fp.isValid(x))
        throw new Error("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new Error("bad point: is not on curve, sqrt error" + err);
      }
      assertCompressionIsSupported();
      const evenY = Fp.isOdd(y);
      const evenH = (head & 1) === 1;
      if (evenH !== evenY)
        y = Fp.neg(y);
      return { x, y };
    } else if (length === uncomp && head === 4) {
      const L = Fp.BYTES;
      const x = Fp.fromBytes(tail.subarray(0, L));
      const y = Fp.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new Error("bad point: is not on curve");
      return { x, y };
    } else {
      throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  const encodePoint = extraOpts.toBytes || pointToBytes;
  const decodePoint = extraOpts.fromBytes || pointFromBytes;
  function weierstrassEquation(x) {
    const x2 = Fp.sqr(x);
    const x3 = Fp.mul(x2, x);
    return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
  }
  function isValidXY(x, y) {
    const left = Fp.sqr(y);
    const right = weierstrassEquation(x);
    return Fp.eql(left, right);
  }
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n2), _4n2);
  const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
  if (Fp.is0(Fp.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp.isValid(n) || banZero && Fp.is0(n))
      throw new Error(`bad point coordinate ${title}`);
    return n;
  }
  function aprjpoint(other) {
    if (!(other instanceof Point))
      throw new Error("Weierstrass Point expected");
  }
  function splitEndoScalarN(k) {
    if (!endo || !endo.basises)
      throw new Error("no endo");
    return _splitEndoScalar(k, endo.basises, Fn.ORDER);
  }
  const toAffineMemo = memoized((p, iz) => {
    const { X, Y, Z } = p;
    if (Fp.eql(Z, Fp.ONE))
      return { x: X, y: Y };
    const is0 = p.is0();
    if (iz == null)
      iz = is0 ? Fp.ONE : Fp.inv(Z);
    const x = Fp.mul(X, iz);
    const y = Fp.mul(Y, iz);
    const zz = Fp.mul(Z, iz);
    if (is0)
      return { x: Fp.ZERO, y: Fp.ZERO };
    if (!Fp.eql(zz, Fp.ONE))
      throw new Error("invZ was invalid");
    return { x, y };
  });
  const assertValidMemo = memoized((p) => {
    if (p.is0()) {
      if (extraOpts.allowInfinityPoint && !Fp.is0(p.Y))
        return;
      throw new Error("bad point: ZERO");
    }
    const { x, y } = p.toAffine();
    if (!Fp.isValid(x) || !Fp.isValid(y))
      throw new Error("bad point: x or y not field elements");
    if (!isValidXY(x, y))
      throw new Error("bad point: equation left != right");
    if (!p.isTorsionFree())
      throw new Error("bad point: not in prime-order subgroup");
    return true;
  });
  function finishEndo(endoBeta, k1p, k2p, k1neg, k2neg) {
    k2p = new Point(Fp.mul(k2p.X, endoBeta), k2p.Y, k2p.Z);
    k1p = negateCt(k1neg, k1p);
    k2p = negateCt(k2neg, k2p);
    return k1p.add(k2p);
  }

  class Point {
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE);
    static ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ZERO);
    static Fp = Fp;
    static Fn = Fn;
    X;
    Y;
    Z;
    constructor(X, Y, Z) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y, true);
      this.Z = acoord("z", Z);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    static fromAffine(p) {
      const { x, y } = p || {};
      if (!p || !Fp.isValid(x) || !Fp.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp.is0(x) && Fp.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp.ONE);
    }
    static fromBytes(bytes) {
      const P = Point.fromAffine(decodePoint(abytes(bytes, undefined, "point")));
      P.assertValidity();
      return P;
    }
    static fromHex(hex) {
      return Point.fromBytes(hexToBytes(hex));
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    precompute(windowSize = 8, isLazy = true) {
      wnaf.createCache(this, windowSize);
      if (!isLazy)
        this.multiply(_3n2);
      return this;
    }
    assertValidity() {
      assertValidMemo(this);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp.isOdd(y);
    }
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
      const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
      return U1 && U2;
    }
    negate() {
      return new Point(this.X, Fp.neg(this.Y), this.Z);
    }
    double() {
      const { a, b } = CURVE;
      const b3 = Fp.mul(b, _3n2);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      let { ZERO: X3, ZERO: Y3, ZERO: Z3 } = Fp;
      let t0 = Fp.mul(X1, X1);
      let t1 = Fp.mul(Y1, Y1);
      let t2 = Fp.mul(Z1, Z1);
      let t3 = Fp.mul(X1, Y1);
      t3 = Fp.add(t3, t3);
      Z3 = Fp.mul(X1, Z1);
      Z3 = Fp.add(Z3, Z3);
      X3 = Fp.mul(a, Z3);
      Y3 = Fp.mul(b3, t2);
      Y3 = Fp.add(X3, Y3);
      X3 = Fp.sub(t1, Y3);
      Y3 = Fp.add(t1, Y3);
      Y3 = Fp.mul(X3, Y3);
      X3 = Fp.mul(t3, X3);
      Z3 = Fp.mul(b3, Z3);
      t2 = Fp.mul(a, t2);
      t3 = Fp.sub(t0, t2);
      t3 = Fp.mul(a, t3);
      t3 = Fp.add(t3, Z3);
      Z3 = Fp.add(t0, t0);
      t0 = Fp.add(Z3, t0);
      t0 = Fp.add(t0, t2);
      t0 = Fp.mul(t0, t3);
      Y3 = Fp.add(Y3, t0);
      t2 = Fp.mul(Y1, Z1);
      t2 = Fp.add(t2, t2);
      t0 = Fp.mul(t2, t3);
      X3 = Fp.sub(X3, t0);
      Z3 = Fp.mul(t2, t1);
      Z3 = Fp.add(Z3, Z3);
      Z3 = Fp.add(Z3, Z3);
      return new Point(X3, Y3, Z3);
    }
    add(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      let { ZERO: X3, ZERO: Y3, ZERO: Z3 } = Fp;
      const a = CURVE.a;
      const b3 = Fp.mul(CURVE.b, _3n2);
      let t0 = Fp.mul(X1, X2);
      let t1 = Fp.mul(Y1, Y2);
      let t2 = Fp.mul(Z1, Z2);
      let t3 = Fp.add(X1, Y1);
      let t4 = Fp.add(X2, Y2);
      t3 = Fp.mul(t3, t4);
      t4 = Fp.add(t0, t1);
      t3 = Fp.sub(t3, t4);
      t4 = Fp.add(X1, Z1);
      let t5 = Fp.add(X2, Z2);
      t4 = Fp.mul(t4, t5);
      t5 = Fp.add(t0, t2);
      t4 = Fp.sub(t4, t5);
      t5 = Fp.add(Y1, Z1);
      X3 = Fp.add(Y2, Z2);
      t5 = Fp.mul(t5, X3);
      X3 = Fp.add(t1, t2);
      t5 = Fp.sub(t5, X3);
      Z3 = Fp.mul(a, t4);
      X3 = Fp.mul(b3, t2);
      Z3 = Fp.add(X3, Z3);
      X3 = Fp.sub(t1, Z3);
      Z3 = Fp.add(t1, Z3);
      Y3 = Fp.mul(X3, Z3);
      t1 = Fp.add(t0, t0);
      t1 = Fp.add(t1, t0);
      t2 = Fp.mul(a, t2);
      t4 = Fp.mul(b3, t4);
      t1 = Fp.add(t1, t2);
      t2 = Fp.sub(t0, t2);
      t2 = Fp.mul(a, t2);
      t4 = Fp.add(t4, t2);
      t0 = Fp.mul(t1, t4);
      Y3 = Fp.add(Y3, t0);
      t0 = Fp.mul(t5, t4);
      X3 = Fp.mul(t3, X3);
      X3 = Fp.sub(X3, t0);
      t0 = Fp.mul(t3, t1);
      Z3 = Fp.mul(t5, Z3);
      Z3 = Fp.add(Z3, t0);
      return new Point(X3, Y3, Z3);
    }
    subtract(other) {
      return this.add(other.negate());
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    multiply(scalar) {
      const { endo } = extraOpts;
      if (!Fn.isValidNot0(scalar))
        throw new Error("invalid scalar: out of range");
      let point, fake;
      const mul = (n) => wnaf.cached(this, n, (p) => normalizeZ(Point, p));
      if (endo) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(scalar);
        const { p: k1p, f: k1f } = mul(k1);
        const { p: k2p, f: k2f } = mul(k2);
        fake = k1f.add(k2f);
        point = finishEndo(endo.beta, k1p, k2p, k1neg, k2neg);
      } else {
        const { p, f } = mul(scalar);
        point = p;
        fake = f;
      }
      return normalizeZ(Point, [point, fake])[0];
    }
    multiplyUnsafe(sc) {
      const { endo } = extraOpts;
      const p = this;
      if (!Fn.isValid(sc))
        throw new Error("invalid scalar: out of range");
      if (sc === _0n4 || p.is0())
        return Point.ZERO;
      if (sc === _1n4)
        return p;
      if (wnaf.hasCache(this))
        return this.multiply(sc);
      if (endo) {
        const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(sc);
        const { p1, p2 } = mulEndoUnsafe(Point, p, k1, k2);
        return finishEndo(endo.beta, p1, p2, k1neg, k2neg);
      } else {
        return wnaf.unsafe(p, sc);
      }
    }
    toAffine(invertedZ) {
      return toAffineMemo(this, invertedZ);
    }
    isTorsionFree() {
      const { isTorsionFree } = extraOpts;
      if (cofactor === _1n4)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.unsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      const { clearCofactor } = extraOpts;
      if (cofactor === _1n4)
        return this;
      if (clearCofactor)
        return clearCofactor(Point, this);
      return this.multiplyUnsafe(cofactor);
    }
    isSmallOrder() {
      return this.multiplyUnsafe(cofactor).is0();
    }
    toBytes(isCompressed = true) {
      abool(isCompressed, "isCompressed");
      this.assertValidity();
      return encodePoint(Point, this, isCompressed);
    }
    toHex(isCompressed = true) {
      return bytesToHex(this.toBytes(isCompressed));
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const bits = Fn.BITS;
  const wnaf = new wNAF(Point, extraOpts.endo ? Math.ceil(bits / 2) : bits);
  Point.BASE.precompute(8);
  return Point;
}
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
function getWLengths(Fp, Fn) {
  return {
    secretKey: Fn.BYTES,
    publicKey: 1 + Fp.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp.BYTES,
    publicKeyHasPrefix: true,
    signature: 2 * Fn.BYTES
  };
}
function ecdh(Point, ecdhOpts = {}) {
  const { Fn } = Point;
  const randomBytes_ = ecdhOpts.randomBytes || randomBytes;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn), { seed: getMinHashLength(Fn.ORDER) });
  function isValidSecretKey(secretKey) {
    try {
      const num = Fn.fromBytes(secretKey);
      return Fn.isValidNot0(num);
    } catch (error) {
      return false;
    }
  }
  function isValidPublicKey(publicKey, isCompressed) {
    const { publicKey: comp, publicKeyUncompressed } = lengths;
    try {
      const l = publicKey.length;
      if (isCompressed === true && l !== comp)
        return false;
      if (isCompressed === false && l !== publicKeyUncompressed)
        return false;
      return !!Point.fromBytes(publicKey);
    } catch (error) {
      return false;
    }
  }
  function randomSecretKey(seed = randomBytes_(lengths.seed)) {
    return mapHashToField(abytes(seed, lengths.seed, "seed"), Fn.ORDER);
  }
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
  }
  function isProbPub(item) {
    const { secretKey, publicKey, publicKeyUncompressed } = lengths;
    if (!isBytes(item))
      return;
    if ("_lengths" in Fn && Fn._lengths || secretKey === publicKey)
      return;
    const l = abytes(item, undefined, "key").length;
    return l === publicKey || l === publicKeyUncompressed;
  }
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = Fn.fromBytes(secretKeyA);
    const b = Point.fromBytes(publicKeyB);
    return b.multiply(s).toBytes(isCompressed);
  }
  const utils = {
    isValidSecretKey,
    isValidPublicKey,
    randomSecretKey
  };
  const keygen = createKeygen(randomSecretKey, getPublicKey);
  return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
}
function ecdsa(Point, hash, ecdsaOpts = {}) {
  ahash(hash);
  validateObject(ecdsaOpts, {}, {
    hmac: "function",
    lowS: "boolean",
    randomBytes: "function",
    bits2int: "function",
    bits2int_modN: "function"
  });
  ecdsaOpts = Object.assign({}, ecdsaOpts);
  const randomBytes2 = ecdsaOpts.randomBytes || randomBytes;
  const hmac2 = ecdsaOpts.hmac || ((key, msg) => hmac(hash, key, msg));
  const { Fp, Fn } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
  const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, ecdsaOpts);
  const defaultSigOpts = {
    prehash: true,
    lowS: typeof ecdsaOpts.lowS === "boolean" ? ecdsaOpts.lowS : true,
    format: "compact",
    extraEntropy: false
  };
  const hasLargeCofactor = CURVE_ORDER * _2n2 < Fp.ORDER;
  function isBiggerThanHalfOrder(number) {
    const HALF = CURVE_ORDER >> _1n4;
    return number > HALF;
  }
  function validateRS(title, num) {
    if (!Fn.isValidNot0(num))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num;
  }
  function assertSmallCofactor() {
    if (hasLargeCofactor)
      throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
  }
  function validateSigLength(bytes, format) {
    validateSigFormat(format);
    const size = lengths.signature;
    const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : undefined;
    return abytes(bytes, sizer);
  }

  class Signature {
    r;
    s;
    recovery;
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null) {
        assertSmallCofactor();
        if (![0, 1, 2, 3].includes(recovery))
          throw new Error("invalid recovery id");
        this.recovery = recovery;
      }
      Object.freeze(this);
    }
    static fromBytes(bytes, format = defaultSigOpts.format) {
      validateSigLength(bytes, format);
      let recid;
      if (format === "der") {
        const { r, s } = DER.toSig(abytes(bytes));
        return new Signature(r, s);
      }
      if (format === "recovered") {
        recid = bytes[0];
        format = "compact";
        bytes = bytes.subarray(1);
      }
      const L = lengths.signature / 2;
      const r = bytes.subarray(0, L);
      const s = bytes.subarray(L, L * 2);
      return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
    }
    static fromHex(hex, format) {
      return this.fromBytes(hexToBytes(hex), format);
    }
    assertRecovery() {
      const { recovery } = this;
      if (recovery == null)
        throw new Error("invalid recovery id: must be present");
      return recovery;
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    recoverPublicKey(messageHash) {
      const { r, s } = this;
      const recovery = this.assertRecovery();
      const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
      if (!Fp.isValid(radj))
        throw new Error("invalid recovery id: sig.r+curve.n != R.x");
      const x = Fp.toBytes(radj);
      const R = Point.fromBytes(concatBytes(pprefix((recovery & 1) === 0), x));
      const ir = Fn.inv(radj);
      const h = bits2int_modN(abytes(messageHash, undefined, "msgHash"));
      const u1 = Fn.create(-h * ir);
      const u2 = Fn.create(s * ir);
      const Q = Point.BASE.multiplyUnsafe(u1).add(R.multiplyUnsafe(u2));
      if (Q.is0())
        throw new Error("invalid recovery: point at infinify");
      Q.assertValidity();
      return Q;
    }
    hasHighS() {
      return isBiggerThanHalfOrder(this.s);
    }
    toBytes(format = defaultSigOpts.format) {
      validateSigFormat(format);
      if (format === "der")
        return hexToBytes(DER.hexFromSig(this));
      const { r, s } = this;
      const rb = Fn.toBytes(r);
      const sb = Fn.toBytes(s);
      if (format === "recovered") {
        assertSmallCofactor();
        return concatBytes(Uint8Array.of(this.assertRecovery()), rb, sb);
      }
      return concatBytes(rb, sb);
    }
    toHex(format) {
      return bytesToHex(this.toBytes(format));
    }
  }
  const bits2int = ecdsaOpts.bits2int || function bits2int_def(bytes) {
    if (bytes.length > 8192)
      throw new Error("input is too large");
    const num = bytesToNumberBE(bytes);
    const delta = bytes.length * 8 - fnBits;
    return delta > 0 ? num >> BigInt(delta) : num;
  };
  const bits2int_modN = ecdsaOpts.bits2int_modN || function bits2int_modN_def(bytes) {
    return Fn.create(bits2int(bytes));
  };
  const ORDER_MASK = bitMask(fnBits);
  function int2octets(num) {
    aInRange("num < 2^" + fnBits, num, _0n4, ORDER_MASK);
    return Fn.toBytes(num);
  }
  function validateMsgAndHash(message, prehash) {
    abytes(message, undefined, "message");
    return prehash ? abytes(hash(message), undefined, "prehashed message") : message;
  }
  function prepSig(message, secretKey, opts) {
    const { lowS, prehash, extraEntropy } = validateSigOpts(opts, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    const h1int = bits2int_modN(message);
    const d = Fn.fromBytes(secretKey);
    if (!Fn.isValidNot0(d))
      throw new Error("invalid private key");
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy != null && extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes2(lengths.secretKey) : extraEntropy;
      seedArgs.push(abytes(e, undefined, "extraEntropy"));
    }
    const seed = concatBytes(...seedArgs);
    const m = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn.isValidNot0(k))
        return;
      const ik = Fn.inv(k);
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn.create(q.x);
      if (r === _0n4)
        return;
      const s = Fn.create(ik * Fn.create(m + r * d));
      if (s === _0n4)
        return;
      let recovery = (q.x === r ? 0 : 2) | Number(q.y & _1n4);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, hasLargeCofactor ? undefined : recovery);
    }
    return { seed, k2sig };
  }
  function sign(message, secretKey, opts = {}) {
    const { seed, k2sig } = prepSig(message, secretKey, opts);
    const drbg = createHmacDrbg(hash.outputLen, Fn.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig.toBytes(opts.format);
  }
  function verify(signature, message, publicKey, opts = {}) {
    const { lowS, prehash, format } = validateSigOpts(opts, defaultSigOpts);
    publicKey = abytes(publicKey, undefined, "publicKey");
    message = validateMsgAndHash(message, prehash);
    if (!isBytes(signature)) {
      const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
      throw new Error("verify expects Uint8Array signature" + end);
    }
    validateSigLength(signature, format);
    try {
      const sig = Signature.fromBytes(signature, format);
      const P = Point.fromBytes(publicKey);
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message);
      const is = Fn.inv(s);
      const u1 = Fn.create(h * is);
      const u2 = Fn.create(r * is);
      const R = Point.BASE.multiplyUnsafe(u1).add(P.multiplyUnsafe(u2));
      if (R.is0())
        return false;
      const v = Fn.create(R.x);
      return v === r;
    } catch (e) {
      return false;
    }
  }
  function recoverPublicKey(signature, message, opts = {}) {
    const { prehash } = validateSigOpts(opts, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
  }
  return Object.freeze({
    keygen,
    getPublicKey,
    getSharedSecret,
    utils,
    lengths,
    Point,
    sign,
    verify,
    recoverPublicKey,
    Signature,
    hash
  });
}
var divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n2) / den, DERErr, DER, _0n4, _1n4, _2n2, _3n2, _4n2;
var init_weierstrass = __esm(() => {
  init_hmac();
  init_utils();
  init_utils2();
  init_curve();
  init_modular();
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  DERErr = class DERErr extends Error {
    constructor(m = "") {
      super(m);
    }
  };
  DER = {
    Err: DERErr,
    _tlv: {
      encode: (tag, data) => {
        const { Err: E } = DER;
        if (tag < 0 || tag > 256)
          throw new E("tlv.encode: wrong tag");
        if (data.length & 1)
          throw new E("tlv.encode: unpadded data");
        const dataLen = data.length / 2;
        const len = numberToHexUnpadded(dataLen);
        if (len.length / 2 & 128)
          throw new E("tlv.encode: long form length too big");
        const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
        const t = numberToHexUnpadded(tag);
        return t + lenLen + len + data;
      },
      decode(tag, data) {
        const { Err: E } = DER;
        let pos = 0;
        if (tag < 0 || tag > 256)
          throw new E("tlv.encode: wrong tag");
        if (data.length < 2 || data[pos++] !== tag)
          throw new E("tlv.decode: wrong tlv");
        const first = data[pos++];
        const isLong = !!(first & 128);
        let length = 0;
        if (!isLong)
          length = first;
        else {
          const lenLen = first & 127;
          if (!lenLen)
            throw new E("tlv.decode(long): indefinite length not supported");
          if (lenLen > 4)
            throw new E("tlv.decode(long): byte length is too big");
          const lengthBytes = data.subarray(pos, pos + lenLen);
          if (lengthBytes.length !== lenLen)
            throw new E("tlv.decode: length bytes not complete");
          if (lengthBytes[0] === 0)
            throw new E("tlv.decode(long): zero leftmost byte");
          for (const b of lengthBytes)
            length = length << 8 | b;
          pos += lenLen;
          if (length < 128)
            throw new E("tlv.decode(long): not minimal encoding");
        }
        const v = data.subarray(pos, pos + length);
        if (v.length !== length)
          throw new E("tlv.decode: wrong value length");
        return { v, l: data.subarray(pos + length) };
      }
    },
    _int: {
      encode(num) {
        const { Err: E } = DER;
        if (num < _0n4)
          throw new E("integer: negative integers are not allowed");
        let hex = numberToHexUnpadded(num);
        if (Number.parseInt(hex[0], 16) & 8)
          hex = "00" + hex;
        if (hex.length & 1)
          throw new E("unexpected DER parsing assertion: unpadded hex");
        return hex;
      },
      decode(data) {
        const { Err: E } = DER;
        if (data[0] & 128)
          throw new E("invalid signature integer: negative");
        if (data[0] === 0 && !(data[1] & 128))
          throw new E("invalid signature integer: unnecessary leading zero");
        return bytesToNumberBE(data);
      }
    },
    toSig(bytes) {
      const { Err: E, _int: int, _tlv: tlv } = DER;
      const data = abytes(bytes, undefined, "signature");
      const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
      if (seqLeftBytes.length)
        throw new E("invalid signature: left bytes after parsing");
      const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
      const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
      if (sLeftBytes.length)
        throw new E("invalid signature: left bytes after parsing");
      return { r: int.decode(rBytes), s: int.decode(sBytes) };
    },
    hexFromSig(sig) {
      const { _tlv: tlv, _int: int } = DER;
      const rs = tlv.encode(2, int.encode(sig.r));
      const ss = tlv.encode(2, int.encode(sig.s));
      const seq = rs + ss;
      return tlv.encode(48, seq);
    }
  };
  _0n4 = BigInt(0);
  _1n4 = BigInt(1);
  _2n2 = BigInt(2);
  _3n2 = BigInt(3);
  _4n2 = BigInt(4);
});

// node_modules/@noble/curves/secp256k1.js
function sqrtMod(y) {
  const P = secp256k1_CURVE.p;
  const _3n = BigInt(3), _6n = BigInt(6), _11n = BigInt(11), _22n = BigInt(22);
  const _23n = BigInt(23), _44n = BigInt(44), _88n = BigInt(88);
  const b2 = y * y * y % P;
  const b3 = b2 * b2 * y % P;
  const b6 = pow2(b3, _3n, P) * b3 % P;
  const b9 = pow2(b6, _3n, P) * b3 % P;
  const b11 = pow2(b9, _2n3, P) * b2 % P;
  const b22 = pow2(b11, _11n, P) * b11 % P;
  const b44 = pow2(b22, _22n, P) * b22 % P;
  const b88 = pow2(b44, _44n, P) * b44 % P;
  const b176 = pow2(b88, _88n, P) * b88 % P;
  const b220 = pow2(b176, _44n, P) * b44 % P;
  const b223 = pow2(b220, _3n, P) * b3 % P;
  const t1 = pow2(b223, _23n, P) * b22 % P;
  const t2 = pow2(t1, _6n, P) * b2 % P;
  const root = pow2(t2, _2n3, P);
  if (!Fpk1.eql(Fpk1.sqr(root), y))
    throw new Error("Cannot find square root");
  return root;
}
function taggedHash(tag, ...messages) {
  let tagP = TAGGED_HASH_PREFIXES[tag];
  if (tagP === undefined) {
    const tagH = sha256(asciiToBytes(tag));
    tagP = concatBytes(tagH, tagH);
    TAGGED_HASH_PREFIXES[tag] = tagP;
  }
  return sha256(concatBytes(tagP, ...messages));
}
function schnorrGetExtPubKey(priv) {
  const { Fn, BASE } = Pointk1;
  const d_ = Fn.fromBytes(priv);
  const p = BASE.multiply(d_);
  const scalar = hasEven(p.y) ? d_ : Fn.neg(d_);
  return { scalar, bytes: pointToBytes(p) };
}
function lift_x(x) {
  const Fp = Fpk1;
  if (!Fp.isValidNot0(x))
    throw new Error("invalid x: Fail if x \u2265 p");
  const xx = Fp.create(x * x);
  const c = Fp.create(xx * x + BigInt(7));
  let y = Fp.sqrt(c);
  if (!hasEven(y))
    y = Fp.neg(y);
  const p = Pointk1.fromAffine({ x, y });
  p.assertValidity();
  return p;
}
function challenge(...args) {
  return Pointk1.Fn.create(num(taggedHash("BIP0340/challenge", ...args)));
}
function schnorrGetPublicKey(secretKey) {
  return schnorrGetExtPubKey(secretKey).bytes;
}
function schnorrSign(message, secretKey, auxRand = randomBytes(32)) {
  const { Fn } = Pointk1;
  const m = abytes(message, undefined, "message");
  const { bytes: px, scalar: d } = schnorrGetExtPubKey(secretKey);
  const a = abytes(auxRand, 32, "auxRand");
  const t = Fn.toBytes(d ^ num(taggedHash("BIP0340/aux", a)));
  const rand = taggedHash("BIP0340/nonce", t, px, m);
  const { bytes: rx, scalar: k } = schnorrGetExtPubKey(rand);
  const e = challenge(rx, px, m);
  const sig = new Uint8Array(64);
  sig.set(rx, 0);
  sig.set(Fn.toBytes(Fn.create(k + e * d)), 32);
  if (!schnorrVerify(sig, m, px))
    throw new Error("sign: Invalid signature produced");
  return sig;
}
function schnorrVerify(signature, message, publicKey) {
  const { Fp, Fn, BASE } = Pointk1;
  const sig = abytes(signature, 64, "signature");
  const m = abytes(message, undefined, "message");
  const pub = abytes(publicKey, 32, "publicKey");
  try {
    const P = lift_x(num(pub));
    const r = num(sig.subarray(0, 32));
    if (!Fp.isValidNot0(r))
      return false;
    const s = num(sig.subarray(32, 64));
    if (!Fn.isValidNot0(s))
      return false;
    const e = challenge(Fn.toBytes(r), pointToBytes(P), m);
    const R = BASE.multiplyUnsafe(s).add(P.multiplyUnsafe(Fn.neg(e)));
    const { x, y } = R.toAffine();
    if (R.is0() || !hasEven(y) || x !== r)
      return false;
    return true;
  } catch (error) {
    return false;
  }
}
var secp256k1_CURVE, secp256k1_ENDO, _0n5, _2n3, Fpk1, Pointk1, secp256k1, TAGGED_HASH_PREFIXES, pointToBytes = (point) => point.toBytes(true).slice(1), hasEven = (y) => y % _2n3 === _0n5, num, schnorr;
var init_secp256k1 = __esm(() => {
  init_sha2();
  init_utils();
  init_curve();
  init_modular();
  init_weierstrass();
  init_utils2();
  /*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  secp256k1_CURVE = {
    p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f"),
    n: BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141"),
    h: BigInt(1),
    a: BigInt(0),
    b: BigInt(7),
    Gx: BigInt("0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"),
    Gy: BigInt("0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8")
  };
  secp256k1_ENDO = {
    beta: BigInt("0x7ae96a2b657c07106e64479eac3434e99cf0497512f58995c1396c28719501ee"),
    basises: [
      [BigInt("0x3086d221a7d46bcde86c90e49284eb15"), -BigInt("0xe4437ed6010e88286f547fa90abfe4c3")],
      [BigInt("0x114ca50f7a8e2f3f657c1108d9d44cfd8"), BigInt("0x3086d221a7d46bcde86c90e49284eb15")]
    ]
  };
  _0n5 = /* @__PURE__ */ BigInt(0);
  _2n3 = /* @__PURE__ */ BigInt(2);
  Fpk1 = Field(secp256k1_CURVE.p, { sqrt: sqrtMod });
  Pointk1 = /* @__PURE__ */ weierstrass(secp256k1_CURVE, {
    Fp: Fpk1,
    endo: secp256k1_ENDO
  });
  secp256k1 = /* @__PURE__ */ ecdsa(Pointk1, sha256);
  TAGGED_HASH_PREFIXES = {};
  num = bytesToNumberBE;
  schnorr = /* @__PURE__ */ (() => {
    const size = 32;
    const seedLength = 48;
    const randomSecretKey = (seed = randomBytes(seedLength)) => {
      return mapHashToField(seed, secp256k1_CURVE.n);
    };
    return {
      keygen: createKeygen(randomSecretKey, schnorrGetPublicKey),
      getPublicKey: schnorrGetPublicKey,
      sign: schnorrSign,
      verify: schnorrVerify,
      Point: Pointk1,
      utils: {
        randomSecretKey,
        taggedHash,
        lift_x,
        pointToBytes
      },
      lengths: {
        secretKey: size,
        publicKey: size,
        publicKeyHasPrefix: false,
        signature: size * 2,
        seed: seedLength
      }
    };
  })();
});

// node_modules/@scure/base/index.js
function isBytes2(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function abytes2(b) {
  if (!isBytes2(b))
    throw new Error("Uint8Array expected");
}
function isArrayOf(isString, arr) {
  if (!Array.isArray(arr))
    return false;
  if (arr.length === 0)
    return true;
  if (isString) {
    return arr.every((item) => typeof item === "string");
  } else {
    return arr.every((item) => Number.isSafeInteger(item));
  }
}
function afn(input) {
  if (typeof input !== "function")
    throw new Error("function expected");
  return true;
}
function astr(label, input) {
  if (typeof input !== "string")
    throw new Error(`${label}: string expected`);
  return true;
}
function anumber2(n) {
  if (!Number.isSafeInteger(n))
    throw new Error(`invalid integer: ${n}`);
}
function aArr(input) {
  if (!Array.isArray(input))
    throw new Error("array expected");
}
function astrArr(label, input) {
  if (!isArrayOf(true, input))
    throw new Error(`${label}: array of strings expected`);
}
function anumArr(label, input) {
  if (!isArrayOf(false, input))
    throw new Error(`${label}: array of numbers expected`);
}
function chain(...args) {
  const id = (a) => a;
  const wrap = (a, b) => (c) => a(b(c));
  const encode = args.map((x) => x.encode).reduceRight(wrap, id);
  const decode = args.map((x) => x.decode).reduce(wrap, id);
  return { encode, decode };
}
function alphabet(letters) {
  const lettersA = typeof letters === "string" ? letters.split("") : letters;
  const len = lettersA.length;
  astrArr("alphabet", lettersA);
  const indexes = new Map(lettersA.map((l, i) => [l, i]));
  return {
    encode: (digits) => {
      aArr(digits);
      return digits.map((i) => {
        if (!Number.isSafeInteger(i) || i < 0 || i >= len)
          throw new Error(`alphabet.encode: digit index outside alphabet "${i}". Allowed: ${letters}`);
        return lettersA[i];
      });
    },
    decode: (input) => {
      aArr(input);
      return input.map((letter) => {
        astr("alphabet.decode", letter);
        const i = indexes.get(letter);
        if (i === undefined)
          throw new Error(`Unknown letter: "${letter}". Allowed: ${letters}`);
        return i;
      });
    }
  };
}
function join(separator = "") {
  astr("join", separator);
  return {
    encode: (from) => {
      astrArr("join.decode", from);
      return from.join(separator);
    },
    decode: (to) => {
      astr("join.decode", to);
      return to.split(separator);
    }
  };
}
function padding(bits, chr = "=") {
  anumber2(bits);
  astr("padding", chr);
  return {
    encode(data) {
      astrArr("padding.encode", data);
      while (data.length * bits % 8)
        data.push(chr);
      return data;
    },
    decode(input) {
      astrArr("padding.decode", input);
      let end = input.length;
      if (end * bits % 8)
        throw new Error("padding: invalid, string should have whole number of bytes");
      for (;end > 0 && input[end - 1] === chr; end--) {
        const last = end - 1;
        const byte = last * bits;
        if (byte % 8 === 0)
          throw new Error("padding: invalid, string has too much padding");
      }
      return input.slice(0, end);
    }
  };
}
function normalize(fn) {
  afn(fn);
  return { encode: (from) => from, decode: (to) => fn(to) };
}
function convertRadix(data, from, to) {
  if (from < 2)
    throw new Error(`convertRadix: invalid from=${from}, base cannot be less than 2`);
  if (to < 2)
    throw new Error(`convertRadix: invalid to=${to}, base cannot be less than 2`);
  aArr(data);
  if (!data.length)
    return [];
  let pos = 0;
  const res = [];
  const digits = Array.from(data, (d) => {
    anumber2(d);
    if (d < 0 || d >= from)
      throw new Error(`invalid integer: ${d}`);
    return d;
  });
  const dlen = digits.length;
  while (true) {
    let carry = 0;
    let done = true;
    for (let i = pos;i < dlen; i++) {
      const digit = digits[i];
      const fromCarry = from * carry;
      const digitBase = fromCarry + digit;
      if (!Number.isSafeInteger(digitBase) || fromCarry / from !== carry || digitBase - digit !== fromCarry) {
        throw new Error("convertRadix: carry overflow");
      }
      const div = digitBase / to;
      carry = digitBase % to;
      const rounded = Math.floor(div);
      digits[i] = rounded;
      if (!Number.isSafeInteger(rounded) || rounded * to + carry !== digitBase)
        throw new Error("convertRadix: carry overflow");
      if (!done)
        continue;
      else if (!rounded)
        pos = i;
      else
        done = false;
    }
    res.push(carry);
    if (done)
      break;
  }
  for (let i = 0;i < data.length - 1 && data[i] === 0; i++)
    res.push(0);
  return res.reverse();
}
function convertRadix2(data, from, to, padding) {
  aArr(data);
  if (from <= 0 || from > 32)
    throw new Error(`convertRadix2: wrong from=${from}`);
  if (to <= 0 || to > 32)
    throw new Error(`convertRadix2: wrong to=${to}`);
  if (radix2carry(from, to) > 32) {
    throw new Error(`convertRadix2: carry overflow from=${from} to=${to} carryBits=${radix2carry(from, to)}`);
  }
  let carry = 0;
  let pos = 0;
  const max = powers[from];
  const mask = powers[to] - 1;
  const res = [];
  for (const n of data) {
    anumber2(n);
    if (n >= max)
      throw new Error(`convertRadix2: invalid data word=${n} from=${from}`);
    carry = carry << from | n;
    if (pos + from > 32)
      throw new Error(`convertRadix2: carry overflow pos=${pos} from=${from}`);
    pos += from;
    for (;pos >= to; pos -= to)
      res.push((carry >> pos - to & mask) >>> 0);
    const pow = powers[pos];
    if (pow === undefined)
      throw new Error("invalid carry");
    carry &= pow - 1;
  }
  carry = carry << to - pos & mask;
  if (!padding && pos >= from)
    throw new Error("Excess padding");
  if (!padding && carry > 0)
    throw new Error(`Non-zero padding: ${carry}`);
  if (padding && pos > 0)
    res.push(carry >>> 0);
  return res;
}
function radix(num) {
  anumber2(num);
  const _256 = 2 ** 8;
  return {
    encode: (bytes) => {
      if (!isBytes2(bytes))
        throw new Error("radix.encode input should be Uint8Array");
      return convertRadix(Array.from(bytes), _256, num);
    },
    decode: (digits) => {
      anumArr("radix.decode", digits);
      return Uint8Array.from(convertRadix(digits, num, _256));
    }
  };
}
function radix2(bits, revPadding = false) {
  anumber2(bits);
  if (bits <= 0 || bits > 32)
    throw new Error("radix2: bits should be in (0..32]");
  if (radix2carry(8, bits) > 32 || radix2carry(bits, 8) > 32)
    throw new Error("radix2: carry overflow");
  return {
    encode: (bytes) => {
      if (!isBytes2(bytes))
        throw new Error("radix2.encode input should be Uint8Array");
      return convertRadix2(Array.from(bytes), 8, bits, !revPadding);
    },
    decode: (digits) => {
      anumArr("radix2.decode", digits);
      return Uint8Array.from(convertRadix2(digits, bits, 8, revPadding));
    }
  };
}
function unsafeWrapper(fn) {
  afn(fn);
  return function(...args) {
    try {
      return fn.apply(null, args);
    } catch (e) {}
  };
}
function bech32Polymod(pre) {
  const b = pre >> 25;
  let chk = (pre & 33554431) << 5;
  for (let i = 0;i < POLYMOD_GENERATORS.length; i++) {
    if ((b >> i & 1) === 1)
      chk ^= POLYMOD_GENERATORS[i];
  }
  return chk;
}
function bechChecksum(prefix, words, encodingConst = 1) {
  const len = prefix.length;
  let chk = 1;
  for (let i = 0;i < len; i++) {
    const c = prefix.charCodeAt(i);
    if (c < 33 || c > 126)
      throw new Error(`Invalid prefix (${prefix})`);
    chk = bech32Polymod(chk) ^ c >> 5;
  }
  chk = bech32Polymod(chk);
  for (let i = 0;i < len; i++)
    chk = bech32Polymod(chk) ^ prefix.charCodeAt(i) & 31;
  for (let v of words)
    chk = bech32Polymod(chk) ^ v;
  for (let i = 0;i < 6; i++)
    chk = bech32Polymod(chk);
  chk ^= encodingConst;
  return BECH_ALPHABET.encode(convertRadix2([chk % powers[30]], 30, 5, false));
}
function genBech32(encoding) {
  const ENCODING_CONST = encoding === "bech32" ? 1 : 734539939;
  const _words = radix2(5);
  const fromWords = _words.decode;
  const toWords = _words.encode;
  const fromWordsUnsafe = unsafeWrapper(fromWords);
  function encode(prefix, words, limit = 90) {
    astr("bech32.encode prefix", prefix);
    if (isBytes2(words))
      words = Array.from(words);
    anumArr("bech32.encode", words);
    const plen = prefix.length;
    if (plen === 0)
      throw new TypeError(`Invalid prefix length ${plen}`);
    const actualLength = plen + 7 + words.length;
    if (limit !== false && actualLength > limit)
      throw new TypeError(`Length ${actualLength} exceeds limit ${limit}`);
    const lowered = prefix.toLowerCase();
    const sum = bechChecksum(lowered, words, ENCODING_CONST);
    return `${lowered}1${BECH_ALPHABET.encode(words)}${sum}`;
  }
  function decode(str, limit = 90) {
    astr("bech32.decode input", str);
    const slen = str.length;
    if (slen < 8 || limit !== false && slen > limit)
      throw new TypeError(`invalid string length: ${slen} (${str}). Expected (8..${limit})`);
    const lowered = str.toLowerCase();
    if (str !== lowered && str !== str.toUpperCase())
      throw new Error(`String must be lowercase or uppercase`);
    const sepIndex = lowered.lastIndexOf("1");
    if (sepIndex === 0 || sepIndex === -1)
      throw new Error(`Letter "1" must be present between prefix and data only`);
    const prefix = lowered.slice(0, sepIndex);
    const data = lowered.slice(sepIndex + 1);
    if (data.length < 6)
      throw new Error("Data must be at least 6 characters long");
    const words = BECH_ALPHABET.decode(data).slice(0, -6);
    const sum = bechChecksum(prefix, words, ENCODING_CONST);
    if (!data.endsWith(sum))
      throw new Error(`Invalid checksum in ${str}: expected "${sum}"`);
    return { prefix, words };
  }
  const decodeUnsafe = unsafeWrapper(decode);
  function decodeToBytes(str) {
    const { prefix, words } = decode(str, false);
    return { prefix, words, bytes: fromWords(words) };
  }
  function encodeFromBytes(prefix, bytes) {
    return encode(prefix, toWords(bytes));
  }
  return {
    encode,
    decode,
    encodeFromBytes,
    decodeToBytes,
    decodeUnsafe,
    fromWords,
    fromWordsUnsafe,
    toWords
  };
}
var gcd = (a, b) => b === 0 ? a : gcd(b, a % b), radix2carry = (from, to) => from + (to - gcd(from, to)), powers, base16, base32, base32nopad, base32hex, base32hexnopad, base32crockford, hasBase64Builtin, decodeBase64Builtin = (s, isUrl) => {
  astr("base64", s);
  const re = isUrl ? /^[A-Za-z0-9=_-]+$/ : /^[A-Za-z0-9=+/]+$/;
  const alphabet = isUrl ? "base64url" : "base64";
  if (s.length > 0 && !re.test(s))
    throw new Error("invalid base64");
  return Uint8Array.fromBase64(s, { alphabet, lastChunkHandling: "strict" });
}, base64, base64nopad, base64url, base64urlnopad, genBase58 = (abc) => chain(radix(58), alphabet(abc), join("")), base58, base58flickr, base58xrp, BECH_ALPHABET, POLYMOD_GENERATORS, bech32, bech32m, hasHexBuiltin2, hexBuiltin, hex;
var init_base = __esm(() => {
  /*! scure-base - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  powers = /* @__PURE__ */ (() => {
    let res = [];
    for (let i = 0;i < 40; i++)
      res.push(2 ** i);
    return res;
  })();
  base16 = chain(radix2(4), alphabet("0123456789ABCDEF"), join(""));
  base32 = chain(radix2(5), alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"), padding(5), join(""));
  base32nopad = chain(radix2(5), alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"), join(""));
  base32hex = chain(radix2(5), alphabet("0123456789ABCDEFGHIJKLMNOPQRSTUV"), padding(5), join(""));
  base32hexnopad = chain(radix2(5), alphabet("0123456789ABCDEFGHIJKLMNOPQRSTUV"), join(""));
  base32crockford = chain(radix2(5), alphabet("0123456789ABCDEFGHJKMNPQRSTVWXYZ"), join(""), normalize((s) => s.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1")));
  hasBase64Builtin = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toBase64 === "function" && typeof Uint8Array.fromBase64 === "function")();
  base64 = hasBase64Builtin ? {
    encode(b) {
      abytes2(b);
      return b.toBase64();
    },
    decode(s) {
      return decodeBase64Builtin(s, false);
    }
  } : chain(radix2(6), alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"), padding(6), join(""));
  base64nopad = chain(radix2(6), alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"), join(""));
  base64url = hasBase64Builtin ? {
    encode(b) {
      abytes2(b);
      return b.toBase64({ alphabet: "base64url" });
    },
    decode(s) {
      return decodeBase64Builtin(s, true);
    }
  } : chain(radix2(6), alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"), padding(6), join(""));
  base64urlnopad = chain(radix2(6), alphabet("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"), join(""));
  base58 = genBase58("123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz");
  base58flickr = genBase58("123456789abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ");
  base58xrp = genBase58("rpshnaf39wBUDNEGHJKLM4PQRST7VWXYZ2bcdeCg65jkm8oFqi1tuvAxyz");
  BECH_ALPHABET = chain(alphabet("qpzry9x8gf2tvdw0s3jn54khce6mua7l"), join(""));
  POLYMOD_GENERATORS = [996825010, 642813549, 513874426, 1027748829, 705979059];
  bech32 = genBech32("bech32");
  bech32m = genBech32("bech32m");
  hasHexBuiltin2 = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function")();
  hexBuiltin = {
    encode(data) {
      abytes2(data);
      return data.toHex();
    },
    decode(s) {
      astr("hex", s);
      return Uint8Array.fromHex(s);
    }
  };
  hex = hasHexBuiltin2 ? hexBuiltin : chain(radix2(4), alphabet("0123456789abcdef"), join(""), normalize((s) => {
    if (typeof s !== "string" || s.length % 2 !== 0)
      throw new TypeError(`hex.decode: expected string, got ${typeof s} with length ${s.length}`);
    return s.toLowerCase();
  }));
});

// node_modules/@noble/ciphers/utils.js
function isBytes3(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function abool2(b) {
  if (typeof b !== "boolean")
    throw new Error(`boolean expected, not ${b}`);
}
function anumber3(n) {
  if (!Number.isSafeInteger(n) || n < 0)
    throw new Error("positive integer expected, got " + n);
}
function abytes3(value, length, title = "") {
  const bytes = isBytes3(value);
  const len = value?.length;
  const needsLen = length !== undefined;
  if (!bytes || needsLen && len !== length) {
    const prefix = title && `"${title}" `;
    const ofLen = needsLen ? ` of length ${length}` : "";
    const got = bytes ? `length=${len}` : `type=${typeof value}`;
    throw new Error(prefix + "expected Uint8Array" + ofLen + ", got " + got);
  }
  return value;
}
function aexists2(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished)
    throw new Error("Hash#digest() has already been called");
}
function aoutput2(out, instance) {
  abytes3(out, undefined, "output");
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error("digestInto() expects output buffer of length at least " + min);
  }
}
function u32(arr) {
  return new Uint32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean2(...arrays) {
  for (let i = 0;i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView2(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function overlapBytes(a, b) {
  return a.buffer === b.buffer && a.byteOffset < b.byteOffset + b.byteLength && b.byteOffset < a.byteOffset + a.byteLength;
}
function complexOverlapBytes(input, output) {
  if (overlapBytes(input, output) && input.byteOffset < output.byteOffset)
    throw new Error("complex overlap of input and output is not supported");
}
function checkOpts(defaults, opts) {
  if (opts == null || typeof opts !== "object")
    throw new Error("options must be defined");
  const merged = Object.assign(defaults, opts);
  return merged;
}
function equalBytes(a, b) {
  if (a.length !== b.length)
    return false;
  let diff = 0;
  for (let i = 0;i < a.length; i++)
    diff |= a[i] ^ b[i];
  return diff === 0;
}
function getOutput(expectedLength, out, onlyAligned = true) {
  if (out === undefined)
    return new Uint8Array(expectedLength);
  if (out.length !== expectedLength)
    throw new Error('"output" expected Uint8Array of length ' + expectedLength + ", got: " + out.length);
  if (onlyAligned && !isAligned32(out))
    throw new Error("invalid output, must be aligned");
  return out;
}
function u64Lengths(dataLength, aadLength, isLE) {
  abool2(isLE);
  const num = new Uint8Array(16);
  const view = createView2(num);
  view.setBigUint64(0, BigInt(aadLength), isLE);
  view.setBigUint64(8, BigInt(dataLength), isLE);
  return num;
}
function isAligned32(bytes) {
  return bytes.byteOffset % 4 === 0;
}
function copyBytes2(bytes) {
  return Uint8Array.from(bytes);
}
var isLE, wrapCipher = (params, constructor) => {
  function wrappedCipher(key, ...args) {
    abytes3(key, undefined, "key");
    if (!isLE)
      throw new Error("Non little-endian hardware is not yet supported");
    if (params.nonceLength !== undefined) {
      const nonce = args[0];
      abytes3(nonce, params.varSizeNonce ? undefined : params.nonceLength, "nonce");
    }
    const tagl = params.tagLength;
    if (tagl && args[1] !== undefined)
      abytes3(args[1], undefined, "AAD");
    const cipher = constructor(key, ...args);
    const checkOutput = (fnLength, output) => {
      if (output !== undefined) {
        if (fnLength !== 2)
          throw new Error("cipher output not supported");
        abytes3(output, undefined, "output");
      }
    };
    let called = false;
    const wrCipher = {
      encrypt(data, output) {
        if (called)
          throw new Error("cannot encrypt() twice with same key + nonce");
        called = true;
        abytes3(data);
        checkOutput(cipher.encrypt.length, output);
        return cipher.encrypt(data, output);
      },
      decrypt(data, output) {
        abytes3(data);
        if (tagl && data.length < tagl)
          throw new Error('"ciphertext" expected length bigger than tagLength=' + tagl);
        checkOutput(cipher.decrypt.length, output);
        return cipher.decrypt(data, output);
      }
    };
    return wrCipher;
  }
  Object.assign(wrappedCipher, params);
  return wrappedCipher;
};
var init_utils3 = __esm(() => {
  /*! noble-ciphers - MIT License (c) 2023 Paul Miller (paulmillr.com) */
  isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
});

// node_modules/@noble/ciphers/aes.js
function validateKeyLength(key) {
  if (![16, 24, 32].includes(key.length))
    throw new Error('"aes key" expected Uint8Array of length 16/24/32, got length=' + key.length);
}
function mul2(n) {
  return n << 1 ^ POLY & -(n >> 7);
}
function mul(a, b) {
  let res = 0;
  for (;b > 0; b >>= 1) {
    res ^= a & -(b & 1);
    a = mul2(a);
  }
  return res;
}
function genTtable(sbox, fn) {
  if (sbox.length !== 256)
    throw new Error("Wrong sbox length");
  const T0 = new Uint32Array(256).map((_, j) => fn(sbox[j]));
  const T1 = T0.map(rotl32_8);
  const T2 = T1.map(rotl32_8);
  const T3 = T2.map(rotl32_8);
  const T01 = new Uint32Array(256 * 256);
  const T23 = new Uint32Array(256 * 256);
  const sbox2 = new Uint16Array(256 * 256);
  for (let i = 0;i < 256; i++) {
    for (let j = 0;j < 256; j++) {
      const idx = i * 256 + j;
      T01[idx] = T0[i] ^ T1[j];
      T23[idx] = T2[i] ^ T3[j];
      sbox2[idx] = sbox[i] << 8 | sbox[j];
    }
  }
  return { sbox, sbox2, T0, T1, T2, T3, T01, T23 };
}
function expandKeyLE(key) {
  abytes3(key);
  const len = key.length;
  validateKeyLength(key);
  const { sbox2 } = tableEncoding;
  const toClean = [];
  if (!isAligned32(key))
    toClean.push(key = copyBytes2(key));
  const k32 = u32(key);
  const Nk = k32.length;
  const subByte = (n) => applySbox(sbox2, n, n, n, n);
  const xk = new Uint32Array(len + 28);
  xk.set(k32);
  for (let i = Nk;i < xk.length; i++) {
    let t = xk[i - 1];
    if (i % Nk === 0)
      t = subByte(rotr32_8(t)) ^ xPowers[i / Nk - 1];
    else if (Nk > 6 && i % Nk === 4)
      t = subByte(t);
    xk[i] = xk[i - Nk] ^ t;
  }
  clean2(...toClean);
  return xk;
}
function expandKeyDecLE(key) {
  const encKey = expandKeyLE(key);
  const xk = encKey.slice();
  const Nk = encKey.length;
  const { sbox2 } = tableEncoding;
  const { T0, T1, T2, T3 } = tableDecoding;
  for (let i = 0;i < Nk; i += 4) {
    for (let j = 0;j < 4; j++)
      xk[i + j] = encKey[Nk - i - 4 + j];
  }
  clean2(encKey);
  for (let i = 4;i < Nk - 4; i++) {
    const x = xk[i];
    const w = applySbox(sbox2, x, x, x, x);
    xk[i] = T0[w & 255] ^ T1[w >>> 8 & 255] ^ T2[w >>> 16 & 255] ^ T3[w >>> 24];
  }
  return xk;
}
function apply0123(T01, T23, s0, s1, s2, s3) {
  return T01[s0 << 8 & 65280 | s1 >>> 8 & 255] ^ T23[s2 >>> 8 & 65280 | s3 >>> 24 & 255];
}
function applySbox(sbox2, s0, s1, s2, s3) {
  return sbox2[s0 & 255 | s1 & 65280] | sbox2[s2 >>> 16 & 255 | s3 >>> 16 & 65280] << 16;
}
function encrypt(xk, s0, s1, s2, s3) {
  const { sbox2, T01, T23 } = tableEncoding;
  let k = 0;
  s0 ^= xk[k++], s1 ^= xk[k++], s2 ^= xk[k++], s3 ^= xk[k++];
  const rounds = xk.length / 4 - 2;
  for (let i = 0;i < rounds; i++) {
    const t0 = xk[k++] ^ apply0123(T01, T23, s0, s1, s2, s3);
    const t1 = xk[k++] ^ apply0123(T01, T23, s1, s2, s3, s0);
    const t2 = xk[k++] ^ apply0123(T01, T23, s2, s3, s0, s1);
    const t3 = xk[k++] ^ apply0123(T01, T23, s3, s0, s1, s2);
    s0 = t0, s1 = t1, s2 = t2, s3 = t3;
  }
  const t0 = xk[k++] ^ applySbox(sbox2, s0, s1, s2, s3);
  const t1 = xk[k++] ^ applySbox(sbox2, s1, s2, s3, s0);
  const t2 = xk[k++] ^ applySbox(sbox2, s2, s3, s0, s1);
  const t3 = xk[k++] ^ applySbox(sbox2, s3, s0, s1, s2);
  return { s0: t0, s1: t1, s2: t2, s3: t3 };
}
function decrypt(xk, s0, s1, s2, s3) {
  const { sbox2, T01, T23 } = tableDecoding;
  let k = 0;
  s0 ^= xk[k++], s1 ^= xk[k++], s2 ^= xk[k++], s3 ^= xk[k++];
  const rounds = xk.length / 4 - 2;
  for (let i = 0;i < rounds; i++) {
    const t0 = xk[k++] ^ apply0123(T01, T23, s0, s3, s2, s1);
    const t1 = xk[k++] ^ apply0123(T01, T23, s1, s0, s3, s2);
    const t2 = xk[k++] ^ apply0123(T01, T23, s2, s1, s0, s3);
    const t3 = xk[k++] ^ apply0123(T01, T23, s3, s2, s1, s0);
    s0 = t0, s1 = t1, s2 = t2, s3 = t3;
  }
  const t0 = xk[k++] ^ applySbox(sbox2, s0, s3, s2, s1);
  const t1 = xk[k++] ^ applySbox(sbox2, s1, s0, s3, s2);
  const t2 = xk[k++] ^ applySbox(sbox2, s2, s1, s0, s3);
  const t3 = xk[k++] ^ applySbox(sbox2, s3, s2, s1, s0);
  return { s0: t0, s1: t1, s2: t2, s3: t3 };
}
function validateBlockDecrypt(data) {
  abytes3(data);
  if (data.length % BLOCK_SIZE !== 0) {
    throw new Error("aes-(cbc/ecb).decrypt ciphertext should consist of blocks with size " + BLOCK_SIZE);
  }
}
function validateBlockEncrypt(plaintext, pcks5, dst) {
  abytes3(plaintext);
  let outLen = plaintext.length;
  const remaining = outLen % BLOCK_SIZE;
  if (!pcks5 && remaining !== 0)
    throw new Error("aec/(cbc-ecb): unpadded plaintext with disabled padding");
  if (!isAligned32(plaintext))
    plaintext = copyBytes2(plaintext);
  const b = u32(plaintext);
  if (pcks5) {
    let left = BLOCK_SIZE - remaining;
    if (!left)
      left = BLOCK_SIZE;
    outLen = outLen + left;
  }
  dst = getOutput(outLen, dst);
  complexOverlapBytes(plaintext, dst);
  const o = u32(dst);
  return { b, o, out: dst };
}
function validatePCKS(data, pcks5) {
  if (!pcks5)
    return data;
  const len = data.length;
  if (!len)
    throw new Error("aes/pcks5: empty ciphertext not allowed");
  const lastByte = data[len - 1];
  if (lastByte <= 0 || lastByte > 16)
    throw new Error("aes/pcks5: wrong padding");
  const out = data.subarray(0, -lastByte);
  for (let i = 0;i < lastByte; i++)
    if (data[len - i - 1] !== lastByte)
      throw new Error("aes/pcks5: wrong padding");
  return out;
}
function padPCKS(left) {
  const tmp = new Uint8Array(16);
  const tmp32 = u32(tmp);
  tmp.set(left);
  const paddingByte = BLOCK_SIZE - left.length;
  for (let i = BLOCK_SIZE - paddingByte;i < BLOCK_SIZE; i++)
    tmp[i] = paddingByte;
  return tmp32;
}
function isBytes32(a) {
  return a instanceof Uint32Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint32Array";
}
function encryptBlock(xk, block) {
  abytes3(block, 16, "block");
  if (!isBytes32(xk))
    throw new Error("_encryptBlock accepts result of expandKeyLE");
  const b32 = u32(block);
  let { s0, s1, s2, s3 } = encrypt(xk, b32[0], b32[1], b32[2], b32[3]);
  b32[0] = s0, b32[1] = s1, b32[2] = s2, b32[3] = s3;
  return block;
}
function dbl(block) {
  let carry = 0;
  for (let i = BLOCK_SIZE - 1;i >= 0; i--) {
    const newCarry = (block[i] & 128) >>> 7;
    block[i] = block[i] << 1 | carry;
    carry = newCarry;
  }
  if (carry) {
    block[BLOCK_SIZE - 1] ^= 135;
  }
  return block;
}
function xorBlock(a, b) {
  if (a.length !== b.length)
    throw new Error("xorBlock: blocks must have same length");
  for (let i = 0;i < a.length; i++) {
    a[i] = a[i] ^ b[i];
  }
  return a;
}

class _CMAC {
  buffer;
  destroyed;
  k1;
  k2;
  xk;
  constructor(key) {
    abytes3(key);
    validateKeyLength(key);
    this.xk = expandKeyLE(key);
    this.buffer = new Uint8Array(0);
    this.destroyed = false;
    const L = new Uint8Array(BLOCK_SIZE);
    encryptBlock(this.xk, L);
    this.k1 = dbl(L);
    this.k2 = dbl(new Uint8Array(this.k1));
  }
  update(data) {
    const { destroyed, buffer } = this;
    if (destroyed)
      throw new Error("CMAC instance was destroyed");
    abytes3(data);
    const newBuffer = new Uint8Array(buffer.length + data.length);
    newBuffer.set(buffer);
    newBuffer.set(data, buffer.length);
    this.buffer = newBuffer;
    return this;
  }
  digest() {
    if (this.destroyed)
      throw new Error("CMAC instance was destroyed");
    const { buffer } = this;
    const msgLen = buffer.length;
    let n = Math.ceil(msgLen / BLOCK_SIZE);
    let flag;
    if (n === 0) {
      n = 1;
      flag = false;
    } else {
      flag = msgLen % BLOCK_SIZE === 0;
    }
    const lastBlockStart = (n - 1) * BLOCK_SIZE;
    const lastBlockData = buffer.subarray(lastBlockStart);
    let m_last;
    if (flag) {
      m_last = xorBlock(new Uint8Array(lastBlockData), this.k1);
    } else {
      const padded = new Uint8Array(BLOCK_SIZE);
      padded.set(lastBlockData);
      padded[lastBlockData.length] = 128;
      m_last = xorBlock(padded, this.k2);
    }
    let x = new Uint8Array(BLOCK_SIZE);
    for (let i = 0;i < n - 1; i++) {
      const m_i = buffer.subarray(i * BLOCK_SIZE, (i + 1) * BLOCK_SIZE);
      xorBlock(x, m_i);
      encryptBlock(this.xk, x);
    }
    xorBlock(x, m_last);
    encryptBlock(this.xk, x);
    clean2(m_last);
    return x;
  }
  destroy() {
    const { buffer, destroyed, xk, k1, k2 } = this;
    if (destroyed)
      return;
    this.destroyed = true;
    clean2(buffer, xk, k1, k2);
  }
}
var BLOCK_SIZE = 16, POLY = 283, sbox, invSbox, rotr32_8 = (n) => n << 24 | n >>> 8, rotl32_8 = (n) => n << 8 | n >>> 24, tableEncoding, tableDecoding, xPowers, cbc, cmac = (key, message) => new _CMAC(key).update(message).digest();
var init_aes = __esm(() => {
  init_utils3();
  sbox = /* @__PURE__ */ (() => {
    const t = new Uint8Array(256);
    for (let i = 0, x = 1;i < 256; i++, x ^= mul2(x))
      t[i] = x;
    const box = new Uint8Array(256);
    box[0] = 99;
    for (let i = 0;i < 255; i++) {
      let x = t[255 - i];
      x |= x << 8;
      box[t[i]] = (x ^ x >> 4 ^ x >> 5 ^ x >> 6 ^ x >> 7 ^ 99) & 255;
    }
    clean2(t);
    return box;
  })();
  invSbox = /* @__PURE__ */ sbox.map((_, j) => sbox.indexOf(j));
  tableEncoding = /* @__PURE__ */ genTtable(sbox, (s) => mul(s, 3) << 24 | s << 16 | s << 8 | mul(s, 2));
  tableDecoding = /* @__PURE__ */ genTtable(invSbox, (s) => mul(s, 11) << 24 | mul(s, 13) << 16 | mul(s, 9) << 8 | mul(s, 14));
  xPowers = /* @__PURE__ */ (() => {
    const p = new Uint8Array(16);
    for (let i = 0, x = 1;i < 16; i++, x = mul2(x))
      p[i] = x;
    return p;
  })();
  cbc = /* @__PURE__ */ wrapCipher({ blockSize: 16, nonceLength: 16 }, function aescbc(key, iv, opts = {}) {
    const pcks5 = !opts.disablePadding;
    return {
      encrypt(plaintext, dst) {
        const xk = expandKeyLE(key);
        const { b, o, out: _out } = validateBlockEncrypt(plaintext, pcks5, dst);
        let _iv = iv;
        const toClean = [xk];
        if (!isAligned32(_iv))
          toClean.push(_iv = copyBytes2(_iv));
        const n32 = u32(_iv);
        let s0 = n32[0], s1 = n32[1], s2 = n32[2], s3 = n32[3];
        let i = 0;
        for (;i + 4 <= b.length; ) {
          s0 ^= b[i + 0], s1 ^= b[i + 1], s2 ^= b[i + 2], s3 ^= b[i + 3];
          ({ s0, s1, s2, s3 } = encrypt(xk, s0, s1, s2, s3));
          o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
        }
        if (pcks5) {
          const tmp32 = padPCKS(plaintext.subarray(i * 4));
          s0 ^= tmp32[0], s1 ^= tmp32[1], s2 ^= tmp32[2], s3 ^= tmp32[3];
          ({ s0, s1, s2, s3 } = encrypt(xk, s0, s1, s2, s3));
          o[i++] = s0, o[i++] = s1, o[i++] = s2, o[i++] = s3;
        }
        clean2(...toClean);
        return _out;
      },
      decrypt(ciphertext, dst) {
        validateBlockDecrypt(ciphertext);
        const xk = expandKeyDecLE(key);
        let _iv = iv;
        const toClean = [xk];
        if (!isAligned32(_iv))
          toClean.push(_iv = copyBytes2(_iv));
        const n32 = u32(_iv);
        dst = getOutput(ciphertext.length, dst);
        if (!isAligned32(ciphertext))
          toClean.push(ciphertext = copyBytes2(ciphertext));
        complexOverlapBytes(ciphertext, dst);
        const b = u32(ciphertext);
        const o = u32(dst);
        let s0 = n32[0], s1 = n32[1], s2 = n32[2], s3 = n32[3];
        for (let i = 0;i + 4 <= b.length; ) {
          const ps0 = s0, ps1 = s1, ps2 = s2, ps3 = s3;
          s0 = b[i + 0], s1 = b[i + 1], s2 = b[i + 2], s3 = b[i + 3];
          const { s0: o0, s1: o1, s2: o2, s3: o3 } = decrypt(xk, s0, s1, s2, s3);
          o[i++] = o0 ^ ps0, o[i++] = o1 ^ ps1, o[i++] = o2 ^ ps2, o[i++] = o3 ^ ps3;
        }
        clean2(...toClean);
        return validatePCKS(dst, pcks5);
      }
    };
  });
  cmac.create = (key) => new _CMAC(key);
});

// node_modules/@noble/ciphers/_arx.js
function rotl(a, b) {
  return a << b | a >>> 32 - b;
}
function isAligned322(b) {
  return b.byteOffset % 4 === 0;
}
function runCipher(core, sigma, key, nonce, data, output, counter, rounds) {
  const len = data.length;
  const block = new Uint8Array(BLOCK_LEN);
  const b32 = u32(block);
  const isAligned = isAligned322(data) && isAligned322(output);
  const d32 = isAligned ? u32(data) : U32_EMPTY;
  const o32 = isAligned ? u32(output) : U32_EMPTY;
  for (let pos = 0;pos < len; counter++) {
    core(sigma, key, nonce, b32, counter, rounds);
    if (counter >= MAX_COUNTER)
      throw new Error("arx: counter overflow");
    const take = Math.min(BLOCK_LEN, len - pos);
    if (isAligned && take === BLOCK_LEN) {
      const pos32 = pos / 4;
      if (pos % 4 !== 0)
        throw new Error("arx: invalid block position");
      for (let j = 0, posj;j < BLOCK_LEN32; j++) {
        posj = pos32 + j;
        o32[posj] = d32[posj] ^ b32[j];
      }
      pos += BLOCK_LEN;
      continue;
    }
    for (let j = 0, posj;j < take; j++) {
      posj = pos + j;
      output[posj] = data[posj] ^ block[j];
    }
    pos += take;
  }
}
function createCipher(core, opts) {
  const { allowShortKeys, extendNonceFn, counterLength, counterRight, rounds } = checkOpts({ allowShortKeys: false, counterLength: 8, counterRight: false, rounds: 20 }, opts);
  if (typeof core !== "function")
    throw new Error("core must be a function");
  anumber3(counterLength);
  anumber3(rounds);
  abool2(counterRight);
  abool2(allowShortKeys);
  return (key, nonce, data, output, counter = 0) => {
    abytes3(key, undefined, "key");
    abytes3(nonce, undefined, "nonce");
    abytes3(data, undefined, "data");
    const len = data.length;
    if (output === undefined)
      output = new Uint8Array(len);
    abytes3(output, undefined, "output");
    anumber3(counter);
    if (counter < 0 || counter >= MAX_COUNTER)
      throw new Error("arx: counter overflow");
    if (output.length < len)
      throw new Error(`arx: output (${output.length}) is shorter than data (${len})`);
    const toClean = [];
    let l = key.length;
    let k;
    let sigma;
    if (l === 32) {
      toClean.push(k = copyBytes2(key));
      sigma = sigma32_32;
    } else if (l === 16 && allowShortKeys) {
      k = new Uint8Array(32);
      k.set(key);
      k.set(key, 16);
      sigma = sigma16_32;
      toClean.push(k);
    } else {
      abytes3(key, 32, "arx key");
      throw new Error("invalid key size");
    }
    if (!isAligned322(nonce))
      toClean.push(nonce = copyBytes2(nonce));
    const k32 = u32(k);
    if (extendNonceFn) {
      if (nonce.length !== 24)
        throw new Error(`arx: extended nonce must be 24 bytes`);
      extendNonceFn(sigma, k32, u32(nonce.subarray(0, 16)), k32);
      nonce = nonce.subarray(16);
    }
    const nonceNcLen = 16 - counterLength;
    if (nonceNcLen !== nonce.length)
      throw new Error(`arx: nonce must be ${nonceNcLen} or 16 bytes`);
    if (nonceNcLen !== 12) {
      const nc = new Uint8Array(12);
      nc.set(nonce, counterRight ? 0 : 12 - nonce.length);
      nonce = nc;
      toClean.push(nonce);
    }
    const n32 = u32(nonce);
    runCipher(core, sigma, k32, n32, data, output, counter, rounds);
    clean2(...toClean);
    return output;
  };
}
var encodeStr = (str) => Uint8Array.from(str.split(""), (c) => c.charCodeAt(0)), sigma16, sigma32, sigma16_32, sigma32_32, BLOCK_LEN = 64, BLOCK_LEN32 = 16, MAX_COUNTER, U32_EMPTY;
var init__arx = __esm(() => {
  init_utils3();
  sigma16 = encodeStr("expand 16-byte k");
  sigma32 = encodeStr("expand 32-byte k");
  sigma16_32 = u32(sigma16);
  sigma32_32 = u32(sigma32);
  MAX_COUNTER = 2 ** 32 - 1;
  U32_EMPTY = Uint32Array.of();
});

// node_modules/@noble/ciphers/_poly1305.js
function u8to16(a, i) {
  return a[i++] & 255 | (a[i++] & 255) << 8;
}

class Poly1305 {
  blockLen = 16;
  outputLen = 16;
  buffer = new Uint8Array(16);
  r = new Uint16Array(10);
  h = new Uint16Array(10);
  pad = new Uint16Array(8);
  pos = 0;
  finished = false;
  constructor(key) {
    key = copyBytes2(abytes3(key, 32, "key"));
    const t0 = u8to16(key, 0);
    const t1 = u8to16(key, 2);
    const t2 = u8to16(key, 4);
    const t3 = u8to16(key, 6);
    const t4 = u8to16(key, 8);
    const t5 = u8to16(key, 10);
    const t6 = u8to16(key, 12);
    const t7 = u8to16(key, 14);
    this.r[0] = t0 & 8191;
    this.r[1] = (t0 >>> 13 | t1 << 3) & 8191;
    this.r[2] = (t1 >>> 10 | t2 << 6) & 7939;
    this.r[3] = (t2 >>> 7 | t3 << 9) & 8191;
    this.r[4] = (t3 >>> 4 | t4 << 12) & 255;
    this.r[5] = t4 >>> 1 & 8190;
    this.r[6] = (t4 >>> 14 | t5 << 2) & 8191;
    this.r[7] = (t5 >>> 11 | t6 << 5) & 8065;
    this.r[8] = (t6 >>> 8 | t7 << 8) & 8191;
    this.r[9] = t7 >>> 5 & 127;
    for (let i = 0;i < 8; i++)
      this.pad[i] = u8to16(key, 16 + 2 * i);
  }
  process(data, offset, isLast = false) {
    const hibit = isLast ? 0 : 1 << 11;
    const { h, r } = this;
    const r0 = r[0];
    const r1 = r[1];
    const r2 = r[2];
    const r3 = r[3];
    const r4 = r[4];
    const r5 = r[5];
    const r6 = r[6];
    const r7 = r[7];
    const r8 = r[8];
    const r9 = r[9];
    const t0 = u8to16(data, offset + 0);
    const t1 = u8to16(data, offset + 2);
    const t2 = u8to16(data, offset + 4);
    const t3 = u8to16(data, offset + 6);
    const t4 = u8to16(data, offset + 8);
    const t5 = u8to16(data, offset + 10);
    const t6 = u8to16(data, offset + 12);
    const t7 = u8to16(data, offset + 14);
    let h0 = h[0] + (t0 & 8191);
    let h1 = h[1] + ((t0 >>> 13 | t1 << 3) & 8191);
    let h2 = h[2] + ((t1 >>> 10 | t2 << 6) & 8191);
    let h3 = h[3] + ((t2 >>> 7 | t3 << 9) & 8191);
    let h4 = h[4] + ((t3 >>> 4 | t4 << 12) & 8191);
    let h5 = h[5] + (t4 >>> 1 & 8191);
    let h6 = h[6] + ((t4 >>> 14 | t5 << 2) & 8191);
    let h7 = h[7] + ((t5 >>> 11 | t6 << 5) & 8191);
    let h8 = h[8] + ((t6 >>> 8 | t7 << 8) & 8191);
    let h9 = h[9] + (t7 >>> 5 | hibit);
    let c = 0;
    let d0 = c + h0 * r0 + h1 * (5 * r9) + h2 * (5 * r8) + h3 * (5 * r7) + h4 * (5 * r6);
    c = d0 >>> 13;
    d0 &= 8191;
    d0 += h5 * (5 * r5) + h6 * (5 * r4) + h7 * (5 * r3) + h8 * (5 * r2) + h9 * (5 * r1);
    c += d0 >>> 13;
    d0 &= 8191;
    let d1 = c + h0 * r1 + h1 * r0 + h2 * (5 * r9) + h3 * (5 * r8) + h4 * (5 * r7);
    c = d1 >>> 13;
    d1 &= 8191;
    d1 += h5 * (5 * r6) + h6 * (5 * r5) + h7 * (5 * r4) + h8 * (5 * r3) + h9 * (5 * r2);
    c += d1 >>> 13;
    d1 &= 8191;
    let d2 = c + h0 * r2 + h1 * r1 + h2 * r0 + h3 * (5 * r9) + h4 * (5 * r8);
    c = d2 >>> 13;
    d2 &= 8191;
    d2 += h5 * (5 * r7) + h6 * (5 * r6) + h7 * (5 * r5) + h8 * (5 * r4) + h9 * (5 * r3);
    c += d2 >>> 13;
    d2 &= 8191;
    let d3 = c + h0 * r3 + h1 * r2 + h2 * r1 + h3 * r0 + h4 * (5 * r9);
    c = d3 >>> 13;
    d3 &= 8191;
    d3 += h5 * (5 * r8) + h6 * (5 * r7) + h7 * (5 * r6) + h8 * (5 * r5) + h9 * (5 * r4);
    c += d3 >>> 13;
    d3 &= 8191;
    let d4 = c + h0 * r4 + h1 * r3 + h2 * r2 + h3 * r1 + h4 * r0;
    c = d4 >>> 13;
    d4 &= 8191;
    d4 += h5 * (5 * r9) + h6 * (5 * r8) + h7 * (5 * r7) + h8 * (5 * r6) + h9 * (5 * r5);
    c += d4 >>> 13;
    d4 &= 8191;
    let d5 = c + h0 * r5 + h1 * r4 + h2 * r3 + h3 * r2 + h4 * r1;
    c = d5 >>> 13;
    d5 &= 8191;
    d5 += h5 * r0 + h6 * (5 * r9) + h7 * (5 * r8) + h8 * (5 * r7) + h9 * (5 * r6);
    c += d5 >>> 13;
    d5 &= 8191;
    let d6 = c + h0 * r6 + h1 * r5 + h2 * r4 + h3 * r3 + h4 * r2;
    c = d6 >>> 13;
    d6 &= 8191;
    d6 += h5 * r1 + h6 * r0 + h7 * (5 * r9) + h8 * (5 * r8) + h9 * (5 * r7);
    c += d6 >>> 13;
    d6 &= 8191;
    let d7 = c + h0 * r7 + h1 * r6 + h2 * r5 + h3 * r4 + h4 * r3;
    c = d7 >>> 13;
    d7 &= 8191;
    d7 += h5 * r2 + h6 * r1 + h7 * r0 + h8 * (5 * r9) + h9 * (5 * r8);
    c += d7 >>> 13;
    d7 &= 8191;
    let d8 = c + h0 * r8 + h1 * r7 + h2 * r6 + h3 * r5 + h4 * r4;
    c = d8 >>> 13;
    d8 &= 8191;
    d8 += h5 * r3 + h6 * r2 + h7 * r1 + h8 * r0 + h9 * (5 * r9);
    c += d8 >>> 13;
    d8 &= 8191;
    let d9 = c + h0 * r9 + h1 * r8 + h2 * r7 + h3 * r6 + h4 * r5;
    c = d9 >>> 13;
    d9 &= 8191;
    d9 += h5 * r4 + h6 * r3 + h7 * r2 + h8 * r1 + h9 * r0;
    c += d9 >>> 13;
    d9 &= 8191;
    c = (c << 2) + c | 0;
    c = c + d0 | 0;
    d0 = c & 8191;
    c = c >>> 13;
    d1 += c;
    h[0] = d0;
    h[1] = d1;
    h[2] = d2;
    h[3] = d3;
    h[4] = d4;
    h[5] = d5;
    h[6] = d6;
    h[7] = d7;
    h[8] = d8;
    h[9] = d9;
  }
  finalize() {
    const { h, pad } = this;
    const g = new Uint16Array(10);
    let c = h[1] >>> 13;
    h[1] &= 8191;
    for (let i = 2;i < 10; i++) {
      h[i] += c;
      c = h[i] >>> 13;
      h[i] &= 8191;
    }
    h[0] += c * 5;
    c = h[0] >>> 13;
    h[0] &= 8191;
    h[1] += c;
    c = h[1] >>> 13;
    h[1] &= 8191;
    h[2] += c;
    g[0] = h[0] + 5;
    c = g[0] >>> 13;
    g[0] &= 8191;
    for (let i = 1;i < 10; i++) {
      g[i] = h[i] + c;
      c = g[i] >>> 13;
      g[i] &= 8191;
    }
    g[9] -= 1 << 13;
    let mask = (c ^ 1) - 1;
    for (let i = 0;i < 10; i++)
      g[i] &= mask;
    mask = ~mask;
    for (let i = 0;i < 10; i++)
      h[i] = h[i] & mask | g[i];
    h[0] = (h[0] | h[1] << 13) & 65535;
    h[1] = (h[1] >>> 3 | h[2] << 10) & 65535;
    h[2] = (h[2] >>> 6 | h[3] << 7) & 65535;
    h[3] = (h[3] >>> 9 | h[4] << 4) & 65535;
    h[4] = (h[4] >>> 12 | h[5] << 1 | h[6] << 14) & 65535;
    h[5] = (h[6] >>> 2 | h[7] << 11) & 65535;
    h[6] = (h[7] >>> 5 | h[8] << 8) & 65535;
    h[7] = (h[8] >>> 8 | h[9] << 5) & 65535;
    let f = h[0] + pad[0];
    h[0] = f & 65535;
    for (let i = 1;i < 8; i++) {
      f = (h[i] + pad[i] | 0) + (f >>> 16) | 0;
      h[i] = f & 65535;
    }
    clean2(g);
  }
  update(data) {
    aexists2(this);
    abytes3(data);
    data = copyBytes2(data);
    const { buffer, blockLen } = this;
    const len = data.length;
    for (let pos = 0;pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        for (;blockLen <= len - pos; pos += blockLen)
          this.process(data, pos);
        continue;
      }
      buffer.set(data.subarray(pos, pos + take), this.pos);
      this.pos += take;
      pos += take;
      if (this.pos === blockLen) {
        this.process(buffer, 0, false);
        this.pos = 0;
      }
    }
    return this;
  }
  destroy() {
    clean2(this.h, this.r, this.buffer, this.pad);
  }
  digestInto(out) {
    aexists2(this);
    aoutput2(out, this);
    this.finished = true;
    const { buffer, h } = this;
    let { pos } = this;
    if (pos) {
      buffer[pos++] = 1;
      for (;pos < 16; pos++)
        buffer[pos] = 0;
      this.process(buffer, 0, true);
    }
    this.finalize();
    let opos = 0;
    for (let i = 0;i < 8; i++) {
      out[opos++] = h[i] >>> 0;
      out[opos++] = h[i] >>> 8;
    }
    return out;
  }
  digest() {
    const { buffer, outputLen } = this;
    this.digestInto(buffer);
    const res = buffer.slice(0, outputLen);
    this.destroy();
    return res;
  }
}
function wrapConstructorWithKey(hashCons) {
  const hashC = (msg, key) => hashCons(key).update(msg).digest();
  const tmp = hashCons(new Uint8Array(32));
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = (key) => hashCons(key);
  return hashC;
}
var poly1305;
var init__poly1305 = __esm(() => {
  init_utils3();
  poly1305 = /* @__PURE__ */ (() => wrapConstructorWithKey((key) => new Poly1305(key)))();
});

// node_modules/@noble/ciphers/chacha.js
function chachaCore(s, k, n, out, cnt, rounds = 20) {
  let y00 = s[0], y01 = s[1], y02 = s[2], y03 = s[3], y04 = k[0], y05 = k[1], y06 = k[2], y07 = k[3], y08 = k[4], y09 = k[5], y10 = k[6], y11 = k[7], y12 = cnt, y13 = n[0], y14 = n[1], y15 = n[2];
  let x00 = y00, x01 = y01, x02 = y02, x03 = y03, x04 = y04, x05 = y05, x06 = y06, x07 = y07, x08 = y08, x09 = y09, x10 = y10, x11 = y11, x12 = y12, x13 = y13, x14 = y14, x15 = y15;
  for (let r = 0;r < rounds; r += 2) {
    x00 = x00 + x04 | 0;
    x12 = rotl(x12 ^ x00, 16);
    x08 = x08 + x12 | 0;
    x04 = rotl(x04 ^ x08, 12);
    x00 = x00 + x04 | 0;
    x12 = rotl(x12 ^ x00, 8);
    x08 = x08 + x12 | 0;
    x04 = rotl(x04 ^ x08, 7);
    x01 = x01 + x05 | 0;
    x13 = rotl(x13 ^ x01, 16);
    x09 = x09 + x13 | 0;
    x05 = rotl(x05 ^ x09, 12);
    x01 = x01 + x05 | 0;
    x13 = rotl(x13 ^ x01, 8);
    x09 = x09 + x13 | 0;
    x05 = rotl(x05 ^ x09, 7);
    x02 = x02 + x06 | 0;
    x14 = rotl(x14 ^ x02, 16);
    x10 = x10 + x14 | 0;
    x06 = rotl(x06 ^ x10, 12);
    x02 = x02 + x06 | 0;
    x14 = rotl(x14 ^ x02, 8);
    x10 = x10 + x14 | 0;
    x06 = rotl(x06 ^ x10, 7);
    x03 = x03 + x07 | 0;
    x15 = rotl(x15 ^ x03, 16);
    x11 = x11 + x15 | 0;
    x07 = rotl(x07 ^ x11, 12);
    x03 = x03 + x07 | 0;
    x15 = rotl(x15 ^ x03, 8);
    x11 = x11 + x15 | 0;
    x07 = rotl(x07 ^ x11, 7);
    x00 = x00 + x05 | 0;
    x15 = rotl(x15 ^ x00, 16);
    x10 = x10 + x15 | 0;
    x05 = rotl(x05 ^ x10, 12);
    x00 = x00 + x05 | 0;
    x15 = rotl(x15 ^ x00, 8);
    x10 = x10 + x15 | 0;
    x05 = rotl(x05 ^ x10, 7);
    x01 = x01 + x06 | 0;
    x12 = rotl(x12 ^ x01, 16);
    x11 = x11 + x12 | 0;
    x06 = rotl(x06 ^ x11, 12);
    x01 = x01 + x06 | 0;
    x12 = rotl(x12 ^ x01, 8);
    x11 = x11 + x12 | 0;
    x06 = rotl(x06 ^ x11, 7);
    x02 = x02 + x07 | 0;
    x13 = rotl(x13 ^ x02, 16);
    x08 = x08 + x13 | 0;
    x07 = rotl(x07 ^ x08, 12);
    x02 = x02 + x07 | 0;
    x13 = rotl(x13 ^ x02, 8);
    x08 = x08 + x13 | 0;
    x07 = rotl(x07 ^ x08, 7);
    x03 = x03 + x04 | 0;
    x14 = rotl(x14 ^ x03, 16);
    x09 = x09 + x14 | 0;
    x04 = rotl(x04 ^ x09, 12);
    x03 = x03 + x04 | 0;
    x14 = rotl(x14 ^ x03, 8);
    x09 = x09 + x14 | 0;
    x04 = rotl(x04 ^ x09, 7);
  }
  let oi = 0;
  out[oi++] = y00 + x00 | 0;
  out[oi++] = y01 + x01 | 0;
  out[oi++] = y02 + x02 | 0;
  out[oi++] = y03 + x03 | 0;
  out[oi++] = y04 + x04 | 0;
  out[oi++] = y05 + x05 | 0;
  out[oi++] = y06 + x06 | 0;
  out[oi++] = y07 + x07 | 0;
  out[oi++] = y08 + x08 | 0;
  out[oi++] = y09 + x09 | 0;
  out[oi++] = y10 + x10 | 0;
  out[oi++] = y11 + x11 | 0;
  out[oi++] = y12 + x12 | 0;
  out[oi++] = y13 + x13 | 0;
  out[oi++] = y14 + x14 | 0;
  out[oi++] = y15 + x15 | 0;
}
function hchacha(s, k, i, out) {
  let x00 = s[0], x01 = s[1], x02 = s[2], x03 = s[3], x04 = k[0], x05 = k[1], x06 = k[2], x07 = k[3], x08 = k[4], x09 = k[5], x10 = k[6], x11 = k[7], x12 = i[0], x13 = i[1], x14 = i[2], x15 = i[3];
  for (let r = 0;r < 20; r += 2) {
    x00 = x00 + x04 | 0;
    x12 = rotl(x12 ^ x00, 16);
    x08 = x08 + x12 | 0;
    x04 = rotl(x04 ^ x08, 12);
    x00 = x00 + x04 | 0;
    x12 = rotl(x12 ^ x00, 8);
    x08 = x08 + x12 | 0;
    x04 = rotl(x04 ^ x08, 7);
    x01 = x01 + x05 | 0;
    x13 = rotl(x13 ^ x01, 16);
    x09 = x09 + x13 | 0;
    x05 = rotl(x05 ^ x09, 12);
    x01 = x01 + x05 | 0;
    x13 = rotl(x13 ^ x01, 8);
    x09 = x09 + x13 | 0;
    x05 = rotl(x05 ^ x09, 7);
    x02 = x02 + x06 | 0;
    x14 = rotl(x14 ^ x02, 16);
    x10 = x10 + x14 | 0;
    x06 = rotl(x06 ^ x10, 12);
    x02 = x02 + x06 | 0;
    x14 = rotl(x14 ^ x02, 8);
    x10 = x10 + x14 | 0;
    x06 = rotl(x06 ^ x10, 7);
    x03 = x03 + x07 | 0;
    x15 = rotl(x15 ^ x03, 16);
    x11 = x11 + x15 | 0;
    x07 = rotl(x07 ^ x11, 12);
    x03 = x03 + x07 | 0;
    x15 = rotl(x15 ^ x03, 8);
    x11 = x11 + x15 | 0;
    x07 = rotl(x07 ^ x11, 7);
    x00 = x00 + x05 | 0;
    x15 = rotl(x15 ^ x00, 16);
    x10 = x10 + x15 | 0;
    x05 = rotl(x05 ^ x10, 12);
    x00 = x00 + x05 | 0;
    x15 = rotl(x15 ^ x00, 8);
    x10 = x10 + x15 | 0;
    x05 = rotl(x05 ^ x10, 7);
    x01 = x01 + x06 | 0;
    x12 = rotl(x12 ^ x01, 16);
    x11 = x11 + x12 | 0;
    x06 = rotl(x06 ^ x11, 12);
    x01 = x01 + x06 | 0;
    x12 = rotl(x12 ^ x01, 8);
    x11 = x11 + x12 | 0;
    x06 = rotl(x06 ^ x11, 7);
    x02 = x02 + x07 | 0;
    x13 = rotl(x13 ^ x02, 16);
    x08 = x08 + x13 | 0;
    x07 = rotl(x07 ^ x08, 12);
    x02 = x02 + x07 | 0;
    x13 = rotl(x13 ^ x02, 8);
    x08 = x08 + x13 | 0;
    x07 = rotl(x07 ^ x08, 7);
    x03 = x03 + x04 | 0;
    x14 = rotl(x14 ^ x03, 16);
    x09 = x09 + x14 | 0;
    x04 = rotl(x04 ^ x09, 12);
    x03 = x03 + x04 | 0;
    x14 = rotl(x14 ^ x03, 8);
    x09 = x09 + x14 | 0;
    x04 = rotl(x04 ^ x09, 7);
  }
  let oi = 0;
  out[oi++] = x00;
  out[oi++] = x01;
  out[oi++] = x02;
  out[oi++] = x03;
  out[oi++] = x12;
  out[oi++] = x13;
  out[oi++] = x14;
  out[oi++] = x15;
}
function computeTag(fn, key, nonce, ciphertext, AAD) {
  if (AAD !== undefined)
    abytes3(AAD, undefined, "AAD");
  const authKey = fn(key, nonce, ZEROS32);
  const lengths = u64Lengths(ciphertext.length, AAD ? AAD.length : 0, true);
  const h = poly1305.create(authKey);
  if (AAD)
    updatePadded(h, AAD);
  updatePadded(h, ciphertext);
  h.update(lengths);
  const res = h.digest();
  clean2(authKey, lengths);
  return res;
}
var chacha20, xchacha20, ZEROS16, updatePadded = (h, msg) => {
  h.update(msg);
  const leftover = msg.length % 16;
  if (leftover)
    h.update(ZEROS16.subarray(leftover));
}, ZEROS32, _poly1305_aead = (xorStream) => (key, nonce, AAD) => {
  const tagLength = 16;
  return {
    encrypt(plaintext, output) {
      const plength = plaintext.length;
      output = getOutput(plength + tagLength, output, false);
      output.set(plaintext);
      const oPlain = output.subarray(0, -tagLength);
      xorStream(key, nonce, oPlain, oPlain, 1);
      const tag = computeTag(xorStream, key, nonce, oPlain, AAD);
      output.set(tag, plength);
      clean2(tag);
      return output;
    },
    decrypt(ciphertext, output) {
      output = getOutput(ciphertext.length - tagLength, output, false);
      const data = ciphertext.subarray(0, -tagLength);
      const passedTag = ciphertext.subarray(-tagLength);
      const tag = computeTag(xorStream, key, nonce, data, AAD);
      if (!equalBytes(passedTag, tag))
        throw new Error("invalid tag");
      output.set(ciphertext.subarray(0, -tagLength));
      xorStream(key, nonce, output, output, 1);
      clean2(tag);
      return output;
    }
  };
}, chacha20poly1305, xchacha20poly1305;
var init_chacha = __esm(() => {
  init__arx();
  init__poly1305();
  init_utils3();
  chacha20 = /* @__PURE__ */ createCipher(chachaCore, {
    counterRight: false,
    counterLength: 4,
    allowShortKeys: false
  });
  xchacha20 = /* @__PURE__ */ createCipher(chachaCore, {
    counterRight: false,
    counterLength: 8,
    extendNonceFn: hchacha,
    allowShortKeys: false
  });
  ZEROS16 = /* @__PURE__ */ new Uint8Array(16);
  ZEROS32 = /* @__PURE__ */ new Uint8Array(32);
  chacha20poly1305 = /* @__PURE__ */ wrapCipher({ blockSize: 64, nonceLength: 12, tagLength: 16 }, _poly1305_aead(chacha20));
  xchacha20poly1305 = /* @__PURE__ */ wrapCipher({ blockSize: 64, nonceLength: 24, tagLength: 16 }, _poly1305_aead(xchacha20));
});

// node_modules/@noble/hashes/hkdf.js
function extract(hash, ikm, salt) {
  ahash(hash);
  if (salt === undefined)
    salt = new Uint8Array(hash.outputLen);
  return hmac(hash, salt, ikm);
}
function expand(hash, prk, info, length = 32) {
  ahash(hash);
  anumber(length, "length");
  const olen = hash.outputLen;
  if (length > 255 * olen)
    throw new Error("Length must be <= 255*HashLen");
  const blocks = Math.ceil(length / olen);
  if (info === undefined)
    info = EMPTY_BUFFER;
  else
    abytes(info, undefined, "info");
  const okm = new Uint8Array(blocks * olen);
  const HMAC = hmac.create(hash, prk);
  const HMACTmp = HMAC._cloneInto();
  const T = new Uint8Array(HMAC.outputLen);
  for (let counter = 0;counter < blocks; counter++) {
    HKDF_COUNTER[0] = counter + 1;
    HMACTmp.update(counter === 0 ? EMPTY_BUFFER : T).update(info).update(HKDF_COUNTER).digestInto(T);
    okm.set(T, olen * counter);
    HMAC._cloneInto(HMACTmp);
  }
  HMAC.destroy();
  HMACTmp.destroy();
  clean(T, HKDF_COUNTER);
  return okm.slice(0, length);
}
var HKDF_COUNTER, EMPTY_BUFFER;
var init_hkdf = __esm(() => {
  init_hmac();
  init_utils();
  HKDF_COUNTER = /* @__PURE__ */ Uint8Array.of(0);
  EMPTY_BUFFER = /* @__PURE__ */ Uint8Array.of();
});

// node_modules/nostr-tools/lib/esm/index.js
function normalizeURL(url) {
  try {
    if (url.indexOf("://") === -1)
      url = "wss://" + url;
    let p = new URL(url);
    if (p.protocol === "http:")
      p.protocol = "ws:";
    else if (p.protocol === "https:")
      p.protocol = "wss:";
    p.pathname = p.pathname.replace(/\/+/g, "/");
    if (p.pathname.endsWith("/"))
      p.pathname = p.pathname.slice(0, -1);
    if (p.port === "80" && p.protocol === "ws:" || p.port === "443" && p.protocol === "wss:")
      p.port = "";
    p.searchParams.sort();
    p.hash = "";
    return p.toString();
  } catch (e) {
    throw new Error(`Invalid URL: ${url}`);
  }
}
function insertEventIntoDescendingList(sortedArray, event) {
  const [idx, found] = binarySearch(sortedArray, (b) => {
    if (event.id === b.id)
      return 0;
    if (event.created_at === b.created_at)
      return -1;
    return b.created_at - event.created_at;
  });
  if (!found) {
    sortedArray.splice(idx, 0, event);
  }
  return sortedArray;
}
function insertEventIntoAscendingList(sortedArray, event) {
  const [idx, found] = binarySearch(sortedArray, (b) => {
    if (event.id === b.id)
      return 0;
    if (event.created_at === b.created_at)
      return -1;
    return event.created_at - b.created_at;
  });
  if (!found) {
    sortedArray.splice(idx, 0, event);
  }
  return sortedArray;
}
function binarySearch(arr, compare) {
  let start = 0;
  let end = arr.length - 1;
  while (start <= end) {
    const mid = Math.floor((start + end) / 2);
    const cmp = compare(arr[mid]);
    if (cmp === 0) {
      return [mid, true];
    }
    if (cmp < 0) {
      end = mid - 1;
    } else {
      start = mid + 1;
    }
  }
  return [start, false];
}
function mergeReverseSortedLists(list1, list2) {
  const result = new Array(list1.length + list2.length);
  result.length = 0;
  let i1 = 0;
  let i2 = 0;
  let sameTimestampIds = [];
  while (i1 < list1.length && i2 < list2.length) {
    let next;
    if (list1[i1]?.created_at > list2[i2]?.created_at) {
      next = list1[i1];
      i1++;
    } else {
      next = list2[i2];
      i2++;
    }
    if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
      if (sameTimestampIds.includes(next.id))
        continue;
    } else {
      sameTimestampIds.length = 0;
    }
    result.push(next);
    sameTimestampIds.push(next.id);
  }
  while (i1 < list1.length) {
    const next = list1[i1];
    i1++;
    if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
      if (sameTimestampIds.includes(next.id))
        continue;
    } else {
      sameTimestampIds.length = 0;
    }
    result.push(next);
    sameTimestampIds.push(next.id);
  }
  while (i2 < list2.length) {
    const next = list2[i2];
    i2++;
    if (result.length > 0 && result[result.length - 1].created_at === next.created_at) {
      if (sameTimestampIds.includes(next.id))
        continue;
    } else {
      sameTimestampIds.length = 0;
    }
    result.push(next);
    sameTimestampIds.push(next.id);
  }
  return result;
}
function isHex32(input) {
  if (input.length !== 64)
    return false;
  for (let i2 = 0;i2 < 64; i2++) {
    let cc = input.charCodeAt(i2);
    if (isNaN(cc) || cc < 48 || cc > 102 || cc > 57 && cc < 97) {
      return false;
    }
  }
  return true;
}
function validateEvent(event) {
  if (!isRecord(event))
    return false;
  if (typeof event.kind !== "number")
    return false;
  if (typeof event.content !== "string")
    return false;
  if (typeof event.created_at !== "number")
    return false;
  if (typeof event.pubkey !== "string")
    return false;
  if (!isHex32(event.pubkey))
    return false;
  if (!Array.isArray(event.tags))
    return false;
  for (let i2 = 0;i2 < event.tags.length; i2++) {
    let tag = event.tags[i2];
    if (!Array.isArray(tag))
      return false;
    for (let j = 0;j < tag.length; j++) {
      if (typeof tag[j] !== "string")
        return false;
    }
  }
  return true;
}
function serializeEvent(evt) {
  if (!validateEvent(evt))
    throw new Error("can't serialize event with wrong or missing properties");
  return JSON.stringify([0, evt.pubkey, evt.created_at, evt.kind, evt.tags, evt.content]);
}
function getEventHash(event) {
  let eventHash = sha256(utf8Encoder.encode(serializeEvent(event)));
  return bytesToHex(eventHash);
}
function isRegularKind(kind) {
  return kind < 1e4 && kind !== 0 && kind !== 3;
}
function isReplaceableKind(kind) {
  return kind === 0 || kind === 3 || 1e4 <= kind && kind < 20000;
}
function isEphemeralKind(kind) {
  return 20000 <= kind && kind < 30000;
}
function isAddressableKind(kind) {
  return 30000 <= kind && kind < 40000;
}
function classifyKind(kind) {
  if (isRegularKind(kind))
    return "regular";
  if (isReplaceableKind(kind))
    return "replaceable";
  if (isEphemeralKind(kind))
    return "ephemeral";
  if (isAddressableKind(kind))
    return "parameterized";
  return "unknown";
}
function isKind(event, kind) {
  const kindAsArray = kind instanceof Array ? kind : [kind];
  return validateEvent(event) && kindAsArray.includes(event.kind) || false;
}
function getHex64(json, field) {
  let len = field.length + 3;
  let idx = json.indexOf(`"${field}":`) + len;
  let s = json.slice(idx).indexOf(`"`) + idx + 1;
  return json.slice(s, s + 64);
}
function getInt(json, field) {
  let len = field.length;
  let idx = json.indexOf(`"${field}":`) + len + 3;
  let sliced = json.slice(idx);
  let end = Math.min(sliced.indexOf(","), sliced.indexOf("}"));
  return parseInt(sliced.slice(0, end), 10);
}
function getSubscriptionId(json) {
  let idx = json.slice(0, 22).indexOf(`"EVENT"`);
  if (idx === -1)
    return null;
  let pstart = json.slice(idx + 7 + 1).indexOf(`"`);
  if (pstart === -1)
    return null;
  let start = idx + 7 + 1 + pstart;
  let pend = json.slice(start + 1, 80).indexOf(`"`);
  if (pend === -1)
    return null;
  let end = start + 1 + pend;
  return json.slice(start + 1, end);
}
function matchEventId(json, id) {
  return id === getHex64(json, "id");
}
function matchEventPubkey(json, pubkey) {
  return pubkey === getHex64(json, "pubkey");
}
function matchEventKind(json, kind) {
  return kind === getInt(json, "kind");
}
function makeAuthEvent(relayURL, challenge) {
  return {
    kind: ClientAuth,
    created_at: Math.floor(Date.now() / 1000),
    tags: [
      ["relay", relayURL],
      ["challenge", challenge]
    ],
    content: ""
  };
}
function integerToUint8Array(number) {
  const uint8Array = new Uint8Array(4);
  uint8Array[0] = number >> 24 & 255;
  uint8Array[1] = number >> 16 & 255;
  uint8Array[2] = number >> 8 & 255;
  uint8Array[3] = number & 255;
  return uint8Array;
}
function decodeNostrURI(nip19code) {
  try {
    if (nip19code.startsWith("nostr:"))
      nip19code = nip19code.substring(6);
    return decode(nip19code);
  } catch (_err) {
    return { type: "invalid", data: null };
  }
}
function decode(code) {
  let { prefix, words } = bech32.decode(code, Bech32MaxSize);
  let data = new Uint8Array(bech32.fromWords(words));
  switch (prefix) {
    case "nprofile": {
      let tlv = parseTLV(data);
      if (!tlv[0]?.[0])
        throw new Error("missing TLV 0 for nprofile");
      if (tlv[0][0].length !== 32)
        throw new Error("TLV 0 should be 32 bytes");
      return {
        type: "nprofile",
        data: {
          pubkey: bytesToHex(tlv[0][0]),
          relays: tlv[1] ? tlv[1].map((d) => utf8Decoder.decode(d)) : []
        }
      };
    }
    case "nevent": {
      let tlv = parseTLV(data);
      if (!tlv[0]?.[0])
        throw new Error("missing TLV 0 for nevent");
      if (tlv[0][0].length !== 32)
        throw new Error("TLV 0 should be 32 bytes");
      if (tlv[2] && tlv[2][0].length !== 32)
        throw new Error("TLV 2 should be 32 bytes");
      if (tlv[3] && tlv[3][0].length !== 4)
        throw new Error("TLV 3 should be 4 bytes");
      return {
        type: "nevent",
        data: {
          id: bytesToHex(tlv[0][0]),
          relays: tlv[1] ? tlv[1].map((d) => utf8Decoder.decode(d)) : [],
          author: tlv[2]?.[0] ? bytesToHex(tlv[2][0]) : undefined,
          kind: tlv[3]?.[0] ? parseInt(bytesToHex(tlv[3][0]), 16) : undefined
        }
      };
    }
    case "naddr": {
      let tlv = parseTLV(data);
      if (!tlv[0]?.[0])
        throw new Error("missing TLV 0 for naddr");
      if (!tlv[2]?.[0])
        throw new Error("missing TLV 2 for naddr");
      if (tlv[2][0].length !== 32)
        throw new Error("TLV 2 should be 32 bytes");
      if (!tlv[3]?.[0])
        throw new Error("missing TLV 3 for naddr");
      if (tlv[3][0].length !== 4)
        throw new Error("TLV 3 should be 4 bytes");
      return {
        type: "naddr",
        data: {
          identifier: utf8Decoder.decode(tlv[0][0]),
          pubkey: bytesToHex(tlv[2][0]),
          kind: parseInt(bytesToHex(tlv[3][0]), 16),
          relays: tlv[1] ? tlv[1].map((d) => utf8Decoder.decode(d)) : []
        }
      };
    }
    case "nsec":
      return { type: prefix, data };
    case "npub":
    case "note":
      return { type: prefix, data: bytesToHex(data) };
    default:
      throw new Error(`unknown prefix ${prefix}`);
  }
}
function parseTLV(data) {
  let result = {};
  let rest = data;
  while (rest.length > 0) {
    if (rest.length < 2)
      throw new Error("not enough data to read TLV");
    let t = rest[0];
    let l = rest[1];
    let v = rest.slice(2, 2 + l);
    rest = rest.slice(2 + l);
    if (v.length < l)
      throw new Error(`not enough data to read on TLV ${t}`);
    result[t] = result[t] || [];
    result[t].push(v);
  }
  return result;
}
function nsecEncode(key) {
  return encodeBytes("nsec", key);
}
function npubEncode(hex) {
  return encodeBytes("npub", hexToBytes(hex));
}
function noteEncode(hex) {
  return encodeBytes("note", hexToBytes(hex));
}
function encodeBech32(prefix, data) {
  let words = bech32.toWords(data);
  return bech32.encode(prefix, words, Bech32MaxSize);
}
function encodeBytes(prefix, bytes) {
  return encodeBech32(prefix, bytes);
}
function nprofileEncode(profile) {
  let data = encodeTLV({
    0: [hexToBytes(profile.pubkey)],
    1: (profile.relays || []).map((url) => utf8Encoder.encode(url))
  });
  return encodeBech32("nprofile", data);
}
function neventEncode(event) {
  let kindArray;
  if (event.kind !== undefined) {
    kindArray = integerToUint8Array(event.kind);
  }
  let data = encodeTLV({
    0: [hexToBytes(event.id)],
    1: (event.relays || []).map((url) => utf8Encoder.encode(url)),
    2: event.author ? [hexToBytes(event.author)] : [],
    3: kindArray ? [new Uint8Array(kindArray)] : []
  });
  return encodeBech32("nevent", data);
}
function naddrEncode(addr) {
  let kind = new ArrayBuffer(4);
  new DataView(kind).setUint32(0, addr.kind, false);
  let data = encodeTLV({
    0: [utf8Encoder.encode(addr.identifier)],
    1: (addr.relays || []).map((url) => utf8Encoder.encode(url)),
    2: [hexToBytes(addr.pubkey)],
    3: [new Uint8Array(kind)]
  });
  return encodeBech32("naddr", data);
}
function encodeTLV(tlv) {
  let entries = [];
  Object.entries(tlv).reverse().forEach(([t, vs]) => {
    vs.forEach((v) => {
      let entry = new Uint8Array(v.length + 2);
      entry.set([parseInt(t)], 0);
      entry.set([v.length], 1);
      entry.set(v, 2);
      entries.push(entry);
    });
  });
  return concatBytes(...entries);
}
function encrypt2(secretKey, pubkey, text) {
  const privkey = secretKey instanceof Uint8Array ? secretKey : hexToBytes(secretKey);
  const key = secp256k1.getSharedSecret(privkey, hexToBytes("02" + pubkey));
  const normalizedKey = getNormalizedX(key);
  let iv = Uint8Array.from(randomBytes(16));
  let plaintext = utf8Encoder.encode(text);
  let ciphertext = cbc(normalizedKey, iv).encrypt(plaintext);
  let ctb64 = base64.encode(new Uint8Array(ciphertext));
  let ivb64 = base64.encode(new Uint8Array(iv.buffer));
  return `${ctb64}?iv=${ivb64}`;
}
function decrypt2(secretKey, pubkey, data) {
  const privkey = secretKey instanceof Uint8Array ? secretKey : hexToBytes(secretKey);
  let [ctb64, ivb64] = data.split("?iv=");
  let key = secp256k1.getSharedSecret(privkey, hexToBytes("02" + pubkey));
  let normalizedKey = getNormalizedX(key);
  let iv = base64.decode(ivb64);
  let ciphertext = base64.decode(ctb64);
  let plaintext = cbc(normalizedKey, iv).decrypt(ciphertext);
  return utf8Decoder.decode(plaintext);
}
function getNormalizedX(key) {
  return key.slice(1, 33);
}
function useFetchImplementation(fetchImplementation) {
  _fetch = fetchImplementation;
}
async function searchDomain(domain, query = "") {
  try {
    const url = `https://${domain}/.well-known/nostr.json?name=${query}`;
    const res = await _fetch(url, { redirect: "manual" });
    if (res.status !== 200) {
      throw Error("Wrong response code");
    }
    const json = await res.json();
    return json.names;
  } catch (_) {
    return {};
  }
}
async function queryProfile(fullname) {
  const match = fullname.match(NIP05_REGEX);
  if (!match)
    return null;
  const [, name = "_", domain] = match;
  try {
    const url = `https://${domain}/.well-known/nostr.json?name=${name}`;
    const res = await _fetch(url, { redirect: "manual" });
    if (res.status !== 200) {
      throw Error("Wrong response code");
    }
    const json = await res.json();
    const pubkey = json.names[name];
    return pubkey ? { pubkey, relays: json.relays?.[pubkey] } : null;
  } catch (_e) {
    return null;
  }
}
async function isValid(pubkey, nip05) {
  const res = await queryProfile(nip05);
  return res ? res.pubkey === pubkey : false;
}
function parse(event) {
  const result = {
    reply: undefined,
    root: undefined,
    mentions: [],
    profiles: [],
    quotes: []
  };
  let maybeParent;
  let maybeRoot;
  for (let i2 = event.tags.length - 1;i2 >= 0; i2--) {
    const tag = event.tags[i2];
    if (tag[0] === "e" && tag[1] && isHex32(tag[1])) {
      const [_, eTagEventId, eTagRelayUrl, eTagMarker, eTagAuthor] = tag;
      const eventPointer = {
        id: eTagEventId,
        relays: eTagRelayUrl ? [eTagRelayUrl] : [],
        author: eTagAuthor && isHex32(eTagAuthor) ? eTagAuthor : undefined
      };
      if (eTagMarker === "root") {
        result.root = eventPointer;
        continue;
      }
      if (eTagMarker === "reply") {
        result.reply = eventPointer;
        continue;
      }
      if (eTagMarker === "mention") {
        result.mentions.push(eventPointer);
        continue;
      }
      if (!maybeParent) {
        maybeParent = eventPointer;
      } else {
        maybeRoot = eventPointer;
      }
      result.mentions.push(eventPointer);
      continue;
    }
    if (tag[0] === "q" && tag[1] && isHex32(tag[1])) {
      const [_, eTagEventId, eTagRelayUrl] = tag;
      result.quotes.push({
        id: eTagEventId,
        relays: eTagRelayUrl ? [eTagRelayUrl] : []
      });
    }
    if (tag[0] === "p" && tag[1] && isHex32(tag[1])) {
      result.profiles.push({
        pubkey: tag[1],
        relays: tag[2] ? [tag[2]] : []
      });
      continue;
    }
  }
  if (!result.root) {
    result.root = maybeRoot || maybeParent || result.reply;
  }
  if (!result.reply) {
    result.reply = maybeParent || result.root;
  }
  [result.reply, result.root].forEach((ref) => {
    if (!ref)
      return;
    let idx = result.mentions.indexOf(ref);
    if (idx !== -1) {
      result.mentions.splice(idx, 1);
    }
    if (ref.author) {
      let author = result.profiles.find((p) => p.pubkey === ref.author);
      if (author && author.relays) {
        if (!ref.relays) {
          ref.relays = [];
        }
        author.relays.forEach((url) => {
          if (ref.relays?.indexOf(url) === -1)
            ref.relays.push(url);
        });
        author.relays = ref.relays;
      }
    }
  });
  result.mentions.forEach((ref) => {
    if (ref.author) {
      let author = result.profiles.find((p) => p.pubkey === ref.author);
      if (author && author.relays) {
        if (!ref.relays) {
          ref.relays = [];
        }
        author.relays.forEach((url) => {
          if (ref.relays.indexOf(url) === -1)
            ref.relays.push(url);
        });
        author.relays = ref.relays;
      }
    }
  });
  return result;
}
function useFetchImplementation2(fetchImplementation) {
  _fetch2 = fetchImplementation;
}
async function fetchRelayInformation(url) {
  return await (await fetch(url.replace("ws://", "http://").replace("wss://", "https://"), {
    headers: { Accept: "application/nostr+json" }
  })).json();
}
function getPow(hex) {
  let count = 0;
  for (let i2 = 0;i2 < 64; i2 += 8) {
    const nibble = parseInt(hex.substring(i2, i2 + 8), 16);
    if (nibble === 0) {
      count += 32;
    } else {
      count += Math.clz32(nibble);
      break;
    }
  }
  return count;
}
function getPowFromBytes(hash) {
  let count = 0;
  for (let i2 = 0;i2 < hash.length; i2++) {
    const byte = hash[i2];
    if (byte === 0) {
      count += 8;
    } else {
      count += Math.clz32(byte) - 24;
      break;
    }
  }
  return count;
}
function minePow(unsigned, difficulty) {
  let count = 0;
  const event = unsigned;
  const tag = ["nonce", count.toString(), difficulty.toString()];
  event.tags.push(tag);
  while (true) {
    const now2 = Math.floor(new Date().getTime() / 1000);
    if (now2 !== event.created_at) {
      count = 0;
      event.created_at = now2;
    }
    tag[1] = (++count).toString();
    const hash = sha256(utf8Encoder.encode(JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content])));
    if (getPowFromBytes(hash) >= difficulty) {
      event.id = bytesToHex(hash);
      break;
    }
  }
  return event;
}
function getConversationKey(privkeyA, pubkeyB) {
  const sharedX = secp256k1.getSharedSecret(privkeyA, hexToBytes("02" + pubkeyB)).subarray(1, 33);
  return extract(sha256, sharedX, utf8Encoder.encode("nip44-v2"));
}
function getMessageKeys(conversationKey, nonce) {
  const keys = expand(sha256, conversationKey, nonce, 76);
  return {
    chacha_key: keys.subarray(0, 32),
    chacha_nonce: keys.subarray(32, 44),
    hmac_key: keys.subarray(44, 76)
  };
}
function calcPaddedLen(len) {
  if (!Number.isSafeInteger(len) || len < 1)
    throw new Error("expected positive integer");
  if (len <= 32)
    return 32;
  const nextPower = 2 ** (Math.floor(Math.log2(len - 1)) + 1);
  const chunk = nextPower <= 256 ? 32 : nextPower / 8;
  return chunk * (Math.floor((len - 1) / chunk) + 1);
}
function writeU16BE(num) {
  if (!Number.isSafeInteger(num) || num < minPlaintextSize || num > 65535)
    throw new Error("invalid plaintext size: must be between 1 and 65535 bytes");
  const arr = new Uint8Array(2);
  new DataView(arr.buffer).setUint16(0, num, false);
  return arr;
}
function writeU32BE(num) {
  if (!Number.isSafeInteger(num) || num < extendedPrefixThreshold || num > maxPlaintextSize)
    throw new Error("invalid plaintext size: must be between 65536 and 4294967295 bytes");
  const arr = new Uint8Array(4);
  new DataView(arr.buffer).setUint32(0, num, false);
  return arr;
}
function pad(plaintext) {
  const unpadded = utf8Encoder.encode(plaintext);
  const unpaddedLen = unpadded.length;
  if (unpaddedLen < minPlaintextSize || unpaddedLen > maxPlaintextSize)
    throw new Error("invalid plaintext size: must be between 1 and 4294967295 bytes");
  const prefix = unpaddedLen >= extendedPrefixThreshold ? concatBytes(new Uint8Array([0, 0]), writeU32BE(unpaddedLen)) : writeU16BE(unpaddedLen);
  const suffix = new Uint8Array(calcPaddedLen(unpaddedLen) - unpaddedLen);
  return concatBytes(prefix, unpadded, suffix);
}
function unpad(padded) {
  const dv = new DataView(padded.buffer, padded.byteOffset, padded.byteLength);
  const firstTwo = dv.getUint16(0);
  let unpaddedLen;
  let prefixLen;
  if (firstTwo === 0) {
    unpaddedLen = dv.getUint32(2);
    if (unpaddedLen < extendedPrefixThreshold)
      throw new Error("invalid padding");
    prefixLen = 6;
  } else {
    unpaddedLen = firstTwo;
    prefixLen = 2;
  }
  const unpadded = padded.subarray(prefixLen, prefixLen + unpaddedLen);
  if (unpaddedLen < minPlaintextSize || unpaddedLen > maxPlaintextSize || unpadded.length !== unpaddedLen || padded.length !== prefixLen + calcPaddedLen(unpaddedLen))
    throw new Error("invalid padding");
  return utf8Decoder.decode(unpadded);
}
function hmacAad(key, message, aad) {
  if (aad.length !== 32)
    throw new Error("AAD associated data must be 32 bytes");
  const combined = concatBytes(aad, message);
  return hmac(sha256, key, combined);
}
function decodePayload(payload) {
  if (typeof payload !== "string")
    throw new Error("payload must be a valid string");
  const plen = payload.length;
  if (plen < 132)
    throw new Error("invalid payload length: " + plen);
  if (payload[0] === "#")
    throw new Error("unknown encryption version");
  let data;
  try {
    data = base64.decode(payload);
  } catch (error) {
    throw new Error("invalid base64: " + error.message);
  }
  const dlen = data.length;
  if (dlen < 99)
    throw new Error("invalid data length: " + dlen);
  const vers = data[0];
  if (vers !== 2)
    throw new Error("unknown encryption version " + vers);
  return {
    nonce: data.subarray(1, 33),
    ciphertext: data.subarray(33, -32),
    mac: data.subarray(-32)
  };
}
function encrypt22(plaintext, conversationKey, nonce = randomBytes(32)) {
  const { chacha_key, chacha_nonce, hmac_key } = getMessageKeys(conversationKey, nonce);
  const padded = pad(plaintext);
  const ciphertext = chacha20(chacha_key, chacha_nonce, padded);
  const mac = hmacAad(hmac_key, ciphertext, nonce);
  return base64.encode(concatBytes(new Uint8Array([2]), nonce, ciphertext, mac));
}
function decrypt22(payload, conversationKey) {
  const { nonce, ciphertext, mac } = decodePayload(payload);
  const { chacha_key, chacha_nonce, hmac_key } = getMessageKeys(conversationKey, nonce);
  const calculatedMac = hmacAad(hmac_key, ciphertext, nonce);
  if (!equalBytes(calculatedMac, mac))
    throw new Error("invalid MAC");
  const padded = chacha20(chacha_key, chacha_nonce, ciphertext);
  return unpad(padded);
}
function createRumor(event, privateKey) {
  const rumor = {
    created_at: now(),
    content: "",
    tags: [],
    ...event,
    pubkey: getPublicKey(privateKey)
  };
  rumor.id = getEventHash(rumor);
  return rumor;
}
function createSeal(rumor, privateKey, recipientPublicKey) {
  return finalizeEvent({
    kind: Seal,
    content: nip44Encrypt(rumor, privateKey, recipientPublicKey),
    created_at: randomNow(),
    tags: []
  }, privateKey);
}
function createWrap(seal, recipientPublicKey) {
  const randomKey = generateSecretKey();
  return finalizeEvent({
    kind: GiftWrap,
    content: nip44Encrypt(seal, randomKey, recipientPublicKey),
    created_at: randomNow(),
    tags: [["p", recipientPublicKey]]
  }, randomKey);
}
function wrapEvent(event, senderPrivateKey, recipientPublicKey) {
  const rumor = createRumor(event, senderPrivateKey);
  const seal = createSeal(rumor, senderPrivateKey, recipientPublicKey);
  return createWrap(seal, recipientPublicKey);
}
function wrapManyEvents(event, senderPrivateKey, recipientsPublicKeys) {
  if (!recipientsPublicKeys || recipientsPublicKeys.length === 0) {
    throw new Error("At least one recipient is required.");
  }
  const senderPublicKey = getPublicKey(senderPrivateKey);
  const wrappeds = [wrapEvent(event, senderPrivateKey, senderPublicKey)];
  recipientsPublicKeys.forEach((recipientPublicKey) => {
    wrappeds.push(wrapEvent(event, senderPrivateKey, recipientPublicKey));
  });
  return wrappeds;
}
function unwrapEvent(wrap, recipientPrivateKey) {
  const unwrappedSeal = nip44Decrypt(wrap, recipientPrivateKey);
  return nip44Decrypt(unwrappedSeal, recipientPrivateKey);
}
function unwrapManyEvents(wrappedEvents, recipientPrivateKey) {
  let unwrappedEvents = [];
  wrappedEvents.forEach((e) => {
    unwrappedEvents.push(unwrapEvent(e, recipientPrivateKey));
  });
  unwrappedEvents.sort((a, b) => a.created_at - b.created_at);
  return unwrappedEvents;
}
function createEvent(recipients, message, conversationTitle, replyTo) {
  const baseEvent = {
    created_at: Math.ceil(Date.now() / 1000),
    kind: PrivateDirectMessage,
    tags: [],
    content: message
  };
  const recipientsArray = Array.isArray(recipients) ? recipients : [recipients];
  recipientsArray.forEach(({ publicKey, relayUrl }) => {
    baseEvent.tags.push(relayUrl ? ["p", publicKey, relayUrl] : ["p", publicKey]);
  });
  if (replyTo) {
    baseEvent.tags.push(["e", replyTo.eventId, replyTo.relayUrl || "", "reply"]);
  }
  if (conversationTitle) {
    baseEvent.tags.push(["subject", conversationTitle]);
  }
  return baseEvent;
}
function wrapEvent2(senderPrivateKey, recipient, message, conversationTitle, replyTo) {
  const event = createEvent(recipient, message, conversationTitle, replyTo);
  return wrapEvent(event, senderPrivateKey, recipient.publicKey);
}
function wrapManyEvents2(senderPrivateKey, recipients, message, conversationTitle, replyTo) {
  if (!recipients || recipients.length === 0) {
    throw new Error("At least one recipient is required.");
  }
  const senderPublicKey = getPublicKey(senderPrivateKey);
  return [{ publicKey: senderPublicKey }, ...recipients].map((recipient) => wrapEvent2(senderPrivateKey, recipient, message, conversationTitle, replyTo));
}
function finishRepostEvent(t, reposted, relayUrl, privateKey) {
  let kind;
  const tags = [...t.tags ?? [], ["e", reposted.id, relayUrl], ["p", reposted.pubkey]];
  if (reposted.kind === ShortTextNote) {
    kind = Repost;
  } else {
    kind = GenericRepost;
    tags.push(["k", String(reposted.kind)]);
  }
  return finalizeEvent({
    kind,
    tags,
    content: t.content === "" || reposted.tags?.find((tag) => tag[0] === "-") ? "" : JSON.stringify(reposted),
    created_at: t.created_at
  }, privateKey);
}
function getRepostedEventPointer(event) {
  if (![Repost, GenericRepost].includes(event.kind)) {
    return;
  }
  let lastETag;
  let lastPTag;
  for (let i2 = event.tags.length - 1;i2 >= 0 && (lastETag === undefined || lastPTag === undefined); i2--) {
    const tag = event.tags[i2];
    if (tag.length >= 2) {
      if (tag[0] === "e" && lastETag === undefined) {
        lastETag = tag;
      } else if (tag[0] === "p" && lastPTag === undefined) {
        lastPTag = tag;
      }
    }
  }
  if (lastETag === undefined) {
    return;
  }
  return {
    id: lastETag[1],
    relays: [lastETag[2], lastPTag?.[2]].filter((x) => typeof x === "string"),
    author: lastPTag?.[1]
  };
}
function getRepostedEvent(event, { skipVerification } = {}) {
  const pointer = getRepostedEventPointer(event);
  if (pointer === undefined || event.content === "") {
    return;
  }
  let repostedEvent;
  try {
    repostedEvent = JSON.parse(event.content);
  } catch (error) {
    return;
  }
  if (repostedEvent.id !== pointer.id) {
    return;
  }
  if (!skipVerification && !verifyEvent(repostedEvent)) {
    return;
  }
  return repostedEvent;
}
function test(value) {
  return typeof value === "string" && new RegExp(`^${NOSTR_URI_REGEX.source}$`).test(value);
}
function parse2(uri) {
  const match = uri.match(new RegExp(`^${NOSTR_URI_REGEX.source}$`));
  if (!match)
    throw new Error(`Invalid Nostr URI: ${uri}`);
  return {
    uri: match[0],
    value: match[1],
    decoded: decode(match[1])
  };
}
function parseKind(kind) {
  if (!kind)
    return;
  return /^\d+$/.test(kind) ? parseInt(kind, 10) : kind;
}
function parseAddressPointer(value, relayUrl) {
  const idx = value.indexOf(":");
  const idx2 = value.indexOf(":", idx + 1);
  if (idx === -1 || idx2 === -1)
    return;
  const kind = parseInt(value.slice(0, idx), 10);
  if (Number.isNaN(kind))
    return;
  const pubkey = value.slice(idx + 1, idx2);
  if (!isHex32(pubkey))
    return;
  return {
    kind,
    pubkey,
    identifier: value.slice(idx2 + 1),
    relays: relayUrl ? [relayUrl] : []
  };
}
function parsePointer(tag) {
  switch (tag[0]) {
    case "E":
    case "e":
      if (!tag[1] || !isHex32(tag[1]))
        return;
      return {
        id: tag[1],
        relays: tag[2] ? [tag[2]] : [],
        author: tag[3] && isHex32(tag[3]) ? tag[3] : undefined
      };
    case "A":
    case "a":
      if (!tag[1])
        return;
      return parseAddressPointer(tag[1], tag[2]);
    case "I":
    case "i":
      if (!tag[1])
        return;
      return {
        value: tag[1],
        hint: tag[2]
      };
  }
}
function parseQuote(tag) {
  if (!tag[1])
    return;
  if (tag[1].includes(":")) {
    return parseAddressPointer(tag[1], tag[2]);
  }
  if (!isHex32(tag[1]))
    return;
  return {
    id: tag[1],
    relays: tag[2] ? [tag[2]] : [],
    author: tag[3] && isHex32(tag[3]) ? tag[3] : undefined
  };
}
function choosePointer(candidates) {
  return candidates.findLast((candidate) => candidate.tagName === "A" || candidate.tagName === "a")?.pointer || candidates.findLast((candidate) => candidate.tagName === "I" || candidate.tagName === "i")?.pointer || candidates.findLast((candidate) => candidate.tagName === "E" || candidate.tagName === "e")?.pointer;
}
function inheritRelayHints(pointer, profiles) {
  if (!pointer || !("id" in pointer) || !pointer.author)
    return;
  const author = profiles.find((profile) => profile.pubkey === pointer.author);
  if (!author || !author.relays)
    return;
  if (!pointer.relays) {
    pointer.relays = [];
  }
  author.relays.forEach((url) => {
    if (pointer.relays.indexOf(url) === -1)
      pointer.relays.push(url);
  });
  author.relays = pointer.relays;
}
function parse3(event) {
  const result = {
    root: undefined,
    rootKind: undefined,
    reply: undefined,
    replyKind: undefined,
    mentions: [],
    quotes: [],
    profiles: []
  };
  const rootCandidates = [];
  const replyCandidates = [];
  for (const tag of event.tags) {
    if ((tag[0] === "E" || tag[0] === "A" || tag[0] === "I") && tag[1]) {
      const pointer = parsePointer(tag);
      if (pointer)
        rootCandidates.push({ tagName: tag[0], pointer });
      continue;
    }
    if ((tag[0] === "e" || tag[0] === "a" || tag[0] === "i") && tag[1]) {
      const pointer = parsePointer(tag);
      if (pointer)
        replyCandidates.push({ tagName: tag[0], pointer });
      continue;
    }
    if (tag[0] === "K") {
      result.rootKind = parseKind(tag[1]);
      continue;
    }
    if (tag[0] === "k") {
      result.replyKind = parseKind(tag[1]);
      continue;
    }
    if (tag[0] === "q") {
      const pointer = parseQuote(tag);
      if (pointer)
        result.quotes.push(pointer);
      continue;
    }
    if ((tag[0] === "P" || tag[0] === "p") && tag[1] && isHex32(tag[1])) {
      result.profiles.push({
        pubkey: tag[1],
        relays: tag[2] ? [tag[2]] : []
      });
    }
  }
  result.root = choosePointer(rootCandidates);
  result.reply = choosePointer(replyCandidates);
  inheritRelayHints(result.root, result.profiles);
  inheritRelayHints(result.reply, result.profiles);
  result.quotes.forEach((pointer) => inheritRelayHints(pointer, result.profiles));
  return result;
}
function finishReactionEvent(t, reacted, privateKey) {
  const inheritedTags = reacted.tags.filter((tag) => tag.length >= 2 && (tag[0] === "e" || tag[0] === "p"));
  return finalizeEvent({
    ...t,
    kind: Reaction,
    tags: [...t.tags ?? [], ...inheritedTags, ["e", reacted.id], ["p", reacted.pubkey]],
    content: t.content ?? "+"
  }, privateKey);
}
function getReactedEventPointer(event) {
  if (event.kind !== Reaction) {
    return;
  }
  let lastETag;
  let lastPTag;
  for (let i2 = event.tags.length - 1;i2 >= 0 && (lastETag === undefined || lastPTag === undefined); i2--) {
    const tag = event.tags[i2];
    if (tag.length >= 2) {
      if (tag[0] === "e" && lastETag === undefined) {
        lastETag = tag;
      } else if (tag[0] === "p" && lastPTag === undefined) {
        lastPTag = tag;
      }
    }
  }
  if (lastETag === undefined || lastPTag === undefined) {
    return;
  }
  return {
    id: lastETag[1],
    relays: [lastETag[2], lastPTag[2]].filter((x) => x !== undefined),
    author: lastPTag[1]
  };
}
function* parse4(content) {
  let emojis = [];
  if (typeof content !== "string") {
    for (let i2 = 0;i2 < content.tags.length; i2++) {
      const tag = content.tags[i2];
      if (tag[0] === "emoji" && tag.length >= 3) {
        emojis.push({ type: "emoji", shortcode: tag[1], url: tag[2] });
      }
    }
    content = content.content;
  }
  const max = content.length;
  let prevIndex = 0;
  let index = 0;
  mainloop:
    while (index < max) {
      const u = content.indexOf(":", index);
      const h = content.indexOf("#", index);
      if (u === -1 && h === -1) {
        break mainloop;
      }
      if (u === -1 || h >= 0 && h < u) {
        if (h === 0 || content[h - 1].match(noCharacter)) {
          const m = content.slice(h + 1, h + MAX_HASHTAG_LENGTH).match(noCharacter);
          const end = m ? h + 1 + m.index : max;
          yield { type: "text", text: content.slice(prevIndex, h) };
          yield { type: "hashtag", value: content.slice(h + 1, end) };
          index = end;
          prevIndex = index;
          continue mainloop;
        }
        index = h + 1;
        continue mainloop;
      }
      if (content.slice(u - 5, u) === "nostr") {
        const m = content.slice(u + 60).match(noCharacter);
        const end = m ? u + 60 + m.index : max;
        try {
          let pointer;
          let { data, type } = decode(content.slice(u + 1, end));
          switch (type) {
            case "npub":
              pointer = { pubkey: data };
              break;
            case "note":
              pointer = { id: data };
              break;
            case "nsec":
              index = end + 1;
              continue;
            default:
              pointer = data;
          }
          if (prevIndex !== u - 5) {
            yield { type: "text", text: content.slice(prevIndex, u - 5) };
          }
          yield { type: "reference", pointer };
          index = end;
          prevIndex = index;
          continue mainloop;
        } catch (_err) {
          index = u + 1;
          continue mainloop;
        }
      } else if (content.slice(u - 5, u) === "https" || content.slice(u - 4, u) === "http") {
        const m = content.slice(u + 4).match(noURLCharacter);
        const end = m ? u + 4 + m.index : max;
        const prefixLen = content[u - 1] === "s" ? 5 : 4;
        try {
          let url = new URL(content.slice(u - prefixLen, end));
          if (url.hostname.indexOf(".") === -1) {
            throw new Error("invalid url");
          }
          if (prevIndex !== u - prefixLen) {
            yield { type: "text", text: content.slice(prevIndex, u - prefixLen) };
          }
          if (/\.(png|jpe?g|gif|webp|heic|svg)$/i.test(url.pathname)) {
            yield { type: "image", url: url.toString() };
            index = end;
            prevIndex = index;
            continue mainloop;
          }
          if (/\.(mp4|avi|webm|mkv|mov)$/i.test(url.pathname)) {
            yield { type: "video", url: url.toString() };
            index = end;
            prevIndex = index;
            continue mainloop;
          }
          if (/\.(mp3|aac|ogg|opus|wav|flac)$/i.test(url.pathname)) {
            yield { type: "audio", url: url.toString() };
            index = end;
            prevIndex = index;
            continue mainloop;
          }
          yield { type: "url", url: url.toString() };
          index = end;
          prevIndex = index;
          continue mainloop;
        } catch (_err) {
          index = end + 1;
          continue mainloop;
        }
      } else if (content.slice(u - 3, u) === "wss" || content.slice(u - 2, u) === "ws") {
        const m = content.slice(u + 4).match(noURLCharacter);
        const end = m ? u + 4 + m.index : max;
        const prefixLen = content[u - 1] === "s" ? 3 : 2;
        try {
          let url = new URL(content.slice(u - prefixLen, end));
          if (url.hostname.indexOf(".") === -1) {
            throw new Error("invalid ws url");
          }
          if (prevIndex !== u - prefixLen) {
            yield { type: "text", text: content.slice(prevIndex, u - prefixLen) };
          }
          yield { type: "relay", url: url.toString() };
          index = end;
          prevIndex = index;
          continue mainloop;
        } catch (_err) {
          index = end + 1;
          continue mainloop;
        }
      } else {
        for (let e = 0;e < emojis.length; e++) {
          const emoji = emojis[e];
          if (content[u + emoji.shortcode.length + 1] === ":" && content.slice(u + 1, u + emoji.shortcode.length + 1) === emoji.shortcode) {
            if (prevIndex !== u) {
              yield { type: "text", text: content.slice(prevIndex, u) };
            }
            yield emoji;
            index = u + emoji.shortcode.length + 2;
            prevIndex = index;
            continue mainloop;
          }
        }
        index = u + 1;
        continue mainloop;
      }
    }
  if (prevIndex !== max) {
    yield { type: "text", text: content.slice(prevIndex) };
  }
}
function* matchAll(content) {
  const matches = content.matchAll(regex());
  for (const match of matches) {
    try {
      const [shortcode, name] = match;
      yield {
        shortcode,
        name,
        start: match.index,
        end: match.index + shortcode.length
      };
    } catch (_e) {}
  }
}
function replaceAll(content, replacer) {
  return content.replaceAll(regex(), (shortcode, name) => {
    return replacer({
      shortcode,
      name
    });
  });
}
function useFetchImplementation3(fetchImplementation) {
  _fetch3 = fetchImplementation;
}
async function validateGithub(pubkey, username, proof) {
  try {
    let res = await (await _fetch3(`https://gist.github.com/${username}/${proof}/raw`)).text();
    return res === `Verifying that I control the following Nostr public key: ${pubkey}`;
  } catch (_) {
    return false;
  }
}
function parseConnectionString(connectionString) {
  const { host, pathname, searchParams } = new URL(connectionString);
  const pubkey = pathname || host;
  const relays = searchParams.getAll("relay");
  const secret = searchParams.get("secret");
  if (!pubkey || relays.length === 0 || !secret) {
    throw new Error("invalid connection string");
  }
  return { pubkey, relay: relays[0], relays, secret };
}
async function makeNwcRequestEvent(pubkey, secretKey, invoice) {
  const content = {
    method: "pay_invoice",
    params: {
      invoice
    }
  };
  const encryptedContent = encrypt2(secretKey, pubkey, JSON.stringify(content));
  const eventTemplate = {
    kind: NWCWalletRequest,
    created_at: Math.round(Date.now() / 1000),
    content: encryptedContent,
    tags: [["p", pubkey]]
  };
  return finalizeEvent(eventTemplate, secretKey);
}
function normalizeIdentifier(name) {
  name = name.trim().toLowerCase();
  name = name.normalize("NFKC");
  return Array.from(name).map((char) => {
    if (/\p{Letter}/u.test(char) || /\p{Number}/u.test(char)) {
      return char;
    }
    return "-";
  }).join("");
}
function useFetchImplementation4(fetchImplementation) {
  _fetch4 = fetchImplementation;
}
async function getZapEndpoint(metadata) {
  try {
    let lnurl = "";
    let { lud06, lud16 } = JSON.parse(metadata.content);
    if (lud16) {
      let [name, domain] = lud16.split("@");
      lnurl = new URL(`/.well-known/lnurlp/${name}`, `https://${domain}`).toString();
    } else if (lud06) {
      let { words } = bech32.decode(lud06, 1000);
      let data = bech32.fromWords(words);
      lnurl = utf8Decoder.decode(data);
    } else {
      return null;
    }
    let res = await _fetch4(lnurl);
    let body = await res.json();
    if (body.allowsNostr && body.nostrPubkey) {
      return body.callback;
    }
  } catch (err) {}
  return null;
}
function makeZapRequest(params) {
  let zr = {
    kind: 9734,
    created_at: Math.round(Date.now() / 1000),
    content: params.comment || "",
    tags: [
      ["p", "pubkey" in params ? params.pubkey : params.event.pubkey],
      ["amount", params.amount.toString()],
      ["relays", ...params.relays]
    ]
  };
  if ("event" in params) {
    zr.tags.push(["e", params.event.id]);
    if (isReplaceableKind(params.event.kind)) {
      const a = ["a", `${params.event.kind}:${params.event.pubkey}:`];
      zr.tags.push(a);
    } else if (isAddressableKind(params.event.kind)) {
      let d = params.event.tags.find(([t, v]) => t === "d" && v);
      if (!d)
        throw new Error("d tag not found or is empty");
      const a = ["a", `${params.event.kind}:${params.event.pubkey}:${d[1]}`];
      zr.tags.push(a);
    }
    zr.tags.push(["k", params.event.kind.toString()]);
  }
  return zr;
}
function validateZapRequest(zapRequestString) {
  let zapRequest;
  try {
    zapRequest = JSON.parse(zapRequestString);
  } catch (err) {
    return "Invalid zap request JSON.";
  }
  if (!validateEvent(zapRequest))
    return "Zap request is not a valid Nostr event.";
  if (!verifyEvent(zapRequest))
    return "Invalid signature on zap request.";
  let p = zapRequest.tags.find(([t, v]) => t === "p" && v);
  if (!p)
    return "Zap request doesn't have a 'p' tag.";
  if (!isHex32(p[1]))
    return "Zap request 'p' tag is not valid hex.";
  let e = zapRequest.tags.find(([t, v]) => t === "e" && v);
  if (e && !isHex32(e[1]))
    return "Zap request 'e' tag is not valid hex.";
  let relays = zapRequest.tags.find(([t, v]) => t === "relays" && v);
  if (!relays)
    return "Zap request doesn't have a 'relays' tag.";
  return null;
}
function makeZapReceipt({
  zapRequest,
  preimage,
  bolt11,
  paidAt
}) {
  let zr = JSON.parse(zapRequest);
  let tagsFromZapRequest = zr.tags.filter(([t]) => t === "e" || t === "p" || t === "a");
  let zap = {
    kind: 9735,
    created_at: Math.round(paidAt.getTime() / 1000),
    content: "",
    tags: [...tagsFromZapRequest, ["P", zr.pubkey], ["bolt11", bolt11], ["description", zapRequest]]
  };
  if (preimage) {
    zap.tags.push(["preimage", preimage]);
  }
  return zap;
}
function getSatoshisAmountFromBolt11(bolt11) {
  if (bolt11.length < 50) {
    return 0;
  }
  bolt11 = bolt11.substring(0, 50);
  const idx = bolt11.lastIndexOf("1");
  if (idx === -1) {
    return 0;
  }
  const hrp = bolt11.substring(0, idx);
  if (!hrp.startsWith("lnbc")) {
    return 0;
  }
  const amount = hrp.substring(4);
  if (amount.length < 1) {
    return 0;
  }
  const char = amount[amount.length - 1];
  const digit = char.charCodeAt(0) - 48;
  const isDigit = digit >= 0 && digit <= 9;
  let cutPoint = amount.length - 1;
  if (isDigit) {
    cutPoint++;
  }
  if (cutPoint < 1) {
    return 0;
  }
  const num = parseInt(amount.substring(0, cutPoint));
  switch (char) {
    case "m":
      return num * 1e5;
    case "u":
      return num * 100;
    case "n":
      return num / 10;
    case "p":
      return num / 1e4;
    default:
      return num * 1e8;
  }
}
function decodeVarInt(buf) {
  let res = 0;
  while (true) {
    if (buf.length === 0)
      throw Error("parse ends prematurely");
    let byte = buf.shift();
    res = res << 7 | byte & 127;
    if ((byte & 128) === 0)
      break;
  }
  return res;
}
function encodeVarInt(n) {
  if (n === 0)
    return new WrappedBuffer(new Uint8Array([0]));
  let o = [];
  while (n !== 0) {
    o.push(n & 127);
    n >>>= 7;
  }
  o.reverse();
  for (let i2 = 0;i2 < o.length - 1; i2++)
    o[i2] |= 128;
  return new WrappedBuffer(new Uint8Array(o));
}
function getByte(buf) {
  return getBytes(buf, 1)[0];
}
function getBytes(buf, n) {
  if (buf.length < n)
    throw Error("parse ends prematurely");
  return buf.shiftN(n);
}
function compareUint8Array(a, b) {
  for (let i2 = 0;i2 < a.byteLength; i2++) {
    if (a[i2] < b[i2])
      return -1;
    if (a[i2] > b[i2])
      return 1;
  }
  if (a.byteLength > b.byteLength)
    return 1;
  if (a.byteLength < b.byteLength)
    return -1;
  return 0;
}
function itemCompare(a, b) {
  if (a.timestamp === b.timestamp) {
    return compareUint8Array(a.id, b.id);
  }
  return a.timestamp - b.timestamp;
}
async function getToken(loginUrl, httpMethod, sign, includeAuthorizationScheme = false, payload) {
  const event = {
    kind: HTTPAuth,
    tags: [
      ["u", loginUrl],
      ["method", httpMethod]
    ],
    created_at: Math.round(new Date().getTime() / 1000),
    content: ""
  };
  if (payload) {
    event.tags.push(["payload", hashPayload(payload)]);
  }
  const signedEvent = await sign(event);
  const authorizationScheme = includeAuthorizationScheme ? _authorizationScheme : "";
  return authorizationScheme + base64.encode(utf8Encoder.encode(JSON.stringify(signedEvent)));
}
async function validateToken(token, url, method) {
  const event = await unpackEventFromToken(token).catch((error) => {
    throw error;
  });
  const valid = await validateEvent2(event, url, method).catch((error) => {
    throw error;
  });
  return valid;
}
async function unpackEventFromToken(token) {
  if (!token) {
    throw new Error("Missing token");
  }
  token = token.replace(_authorizationScheme, "");
  const eventB64 = utf8Decoder.decode(base64.decode(token));
  if (!eventB64 || eventB64.length === 0 || !eventB64.startsWith("{")) {
    throw new Error("Invalid token");
  }
  const event = JSON.parse(eventB64);
  return event;
}
function validateEventTimestamp(event) {
  if (!event.created_at) {
    return false;
  }
  return Math.round(new Date().getTime() / 1000) - event.created_at < 60;
}
function validateEventKind(event) {
  return event.kind === HTTPAuth;
}
function validateEventUrlTag(event, url) {
  const urlTag = event.tags.find((t) => t[0] === "u");
  if (!urlTag) {
    return false;
  }
  return urlTag.length > 0 && urlTag[1] === url;
}
function validateEventMethodTag(event, method) {
  const methodTag = event.tags.find((t) => t[0] === "method");
  if (!methodTag) {
    return false;
  }
  return methodTag.length > 0 && methodTag[1].toLowerCase() === method.toLowerCase();
}
function hashPayload(payload) {
  const hash = sha256(utf8Encoder.encode(JSON.stringify(payload)));
  return bytesToHex(hash);
}
function validateEventPayloadTag(event, payload) {
  const payloadTag = event.tags.find((t) => t[0] === "payload");
  if (!payloadTag) {
    return false;
  }
  const payloadHash = hashPayload(payload);
  return payloadTag.length > 0 && payloadTag[1] === payloadHash;
}
async function validateEvent2(event, url, method, body) {
  if (!verifyEvent(event)) {
    throw new Error("Invalid nostr event, signature invalid");
  }
  if (!validateEventKind(event)) {
    throw new Error("Invalid nostr event, kind invalid");
  }
  if (!validateEventTimestamp(event)) {
    throw new Error("Invalid nostr event, created_at timestamp invalid");
  }
  if (!validateEventUrlTag(event, url)) {
    throw new Error("Invalid nostr event, url tag invalid");
  }
  if (!validateEventMethodTag(event, method)) {
    throw new Error("Invalid nostr event, method tag invalid");
  }
  if (Boolean(body) && typeof body === "object" && Object.keys(body).length > 0) {
    if (!validateEventPayloadTag(event, body)) {
      throw new Error("Invalid nostr event, payload tag does not match request body hash");
    }
  }
  return true;
}
var __defProp2, __export2 = (target, all) => {
  for (var name in all)
    __defProp2(target, name, { get: all[name], enumerable: true });
}, utils_exports, utf8Decoder, utf8Encoder, verifiedSymbol, isRecord = (obj) => obj instanceof Object, JS = class {
  generateSecretKey() {
    return schnorr.utils.randomSecretKey();
  }
  getPublicKey(secretKey) {
    return bytesToHex(schnorr.getPublicKey(secretKey));
  }
  finalizeEvent(t, secretKey) {
    const event = t;
    event.pubkey = bytesToHex(schnorr.getPublicKey(secretKey));
    event.id = getEventHash(event);
    event.sig = bytesToHex(schnorr.sign(hexToBytes(getEventHash(event)), secretKey));
    event[verifiedSymbol] = true;
    return event;
  }
  verifyEvent(event) {
    if (typeof event[verifiedSymbol] === "boolean")
      return event[verifiedSymbol];
    try {
      const hash = getEventHash(event);
      if (hash !== event.id) {
        event[verifiedSymbol] = false;
        return false;
      }
      const valid = schnorr.verify(hexToBytes(event.sig), hexToBytes(hash), hexToBytes(event.pubkey));
      event[verifiedSymbol] = valid;
      return valid;
    } catch (err) {
      event[verifiedSymbol] = false;
      return false;
    }
  }
}, i, generateSecretKey, getPublicKey, finalizeEvent, verifyEvent, kinds_exports, Metadata = 0, ShortTextNote = 1, RecommendRelay = 2, Contacts = 3, EncryptedDirectMessage = 4, EventDeletion = 5, Repost = 6, Reaction = 7, BadgeAward = 8, ChatMessage = 9, SimpleGroupThreadedReply = 10, ForumThread = 11, SimpleGroupReply = 12, Seal = 13, PrivateDirectMessage = 14, FileMessage = 15, GenericRepost = 16, ReactionToWebsite = 17, Photo = 20, NormalVideo = 21, ShortVideo = 22, PublicMessage = 24, ChannelCreation = 40, ChannelMetadata = 41, ChannelMessage = 42, ChannelHideMessage = 43, ChannelMuteUser = 44, PodcastEpisode = 54, Chess = 64, MergeRequests = 818, PollResponse = 1018, Bid = 1021, BidConfirmation = 1022, OpenTimestamps = 1040, GiftWrap = 1059, FileMetadata = 1063, Poll = 1068, Comment = 1111, Voice = 1222, Scroll = 1227, VoiceComment = 1244, LiveChatMessage = 1311, CodeSnippet = 1337, Patch = 1617, GitPullRequest = 1618, GitPullRequestUpdate = 1619, Issue = 1621, Reply = 1622, StatusOpen = 1630, StatusApplied = 1631, StatusClosed = 1632, StatusDraft = 1633, ProblemTracker = 1971, Report = 1984, Reporting = 1984, Label = 1985, RelayReviews = 1986, AIEmbeddings = 1987, Torrent = 2003, TorrentComment = 2004, CoinjoinPool = 2022, DecoupledKeyClientAnnouncement = 4454, DecoupledEncryptionKeyDistribution = 4455, CommunityPostApproval = 4550, JobRequest = 5999, JobResult = 6999, JobFeedback = 7000, ReservedCashuWalletTokens = 7374, CashuWalletTokens = 7375, CashuWalletHistory = 7376, GeocacheLog = 7516, GeocacheProofOfFind = 7517, SimpleGroupPutUser = 9000, SimpleGroupRemoveUser = 9001, SimpleGroupEditMetadata = 9002, SimpleGroupDeleteEvent = 9005, SimpleGroupCreateGroup = 9007, SimpleGroupDeleteGroup = 9008, SimpleGroupCreateInvite = 9009, SimpleGroupJoinRequest = 9021, SimpleGroupLeaveRequest = 9022, ZapGoal = 9041, NutZap = 9321, TidalLogin = 9467, ZapRequest = 9734, Zap = 9735, Highlights = 9802, Mutelist = 1e4, Pinlist = 10001, RelayList = 10002, BookmarkList = 10003, CommunitiesList = 10004, PublicChatsList = 10005, BlockedRelaysList = 10006, SearchRelaysList = 10007, SimpleGroupList = 10009, FavoriteRelays = 10012, PrivateEventRelayList = 10013, InterestsList = 10015, NutZapInfo = 10019, MediaFollows = 10020, FavoriteFollowSets = 10021, UserEmojiList = 10030, DecoupledKeyAnnouncement = 10044, DirectMessageRelaysList = 10050, FavoritePodcasts = 10054, BlossomServerList = 10063, FileServerPreference = 10096, GoodWikiAuthorList = 10101, GoodWikiRelayList = 10102, PodcastMetadata = 10154, AuthoredPodcasts = 10164, RelayMonitorAnnouncement = 10166, RoomPresence = 10312, UserGraspList = 10317, ProxyAnnouncement = 10377, TransportMethodAnnouncement = 11111, NWCWalletInfo = 13194, NsiteRoot = 15128, CashuWalletEvent = 17375, LightningPubRPC = 21000, ClientAuth = 22242, NWCWalletRequest = 23194, NWCWalletResponse = 23195, NostrConnect = 24133, BlobsAuth = 24242, HTTPAuth = 27235, Followsets = 30000, Genericlists = 30001, Relaysets = 30002, Bookmarksets = 30003, Curationsets = 30004, CuratedVideoSets = 30005, MuteSets = 30007, ProfileBadges = 30008, BadgeDefinition = 30009, Interestsets = 30015, CreateOrUpdateStall = 30017, CreateOrUpdateProduct = 30018, MarketplaceUI = 30019, ProductSoldAsAuction = 30020, LongFormArticle = 30023, DraftLong = 30024, Emojisets = 30030, ModularArticleHeader = 30040, ModularArticleContent = 30041, ReleaseArtifactSets = 30063, Application = 30078, RelayDiscovery = 30166, AppCurationSet = 30267, LiveEvent = 30311, InteractiveRoom = 30312, ConferenceEvent = 30313, UserStatuses = 30315, SlideSet = 30388, ClassifiedListing = 30402, DraftClassifiedListing = 30403, RepositoryAnnouncement = 30617, RepositoryState = 30618, WikiArticle = 30818, Redirects = 30819, DraftEvent = 31234, LinkSet = 31388, Feed = 31890, Date2 = 31922, Time = 31923, Calendar = 31924, CalendarEventRSVP = 31925, RelayReview = 31987, Handlerrecommendation = 31989, Handlerinformation = 31990, SoftwareApplication = 32267, LegacyNsiteFile = 34128, VideoViewEvent = 34237, CommunityDefinition = 34550, NsiteNamed = 35128, GeocacheListing = 37515, GeocacheLogEntry = 37516, CashuMintAnnouncement = 38172, FedimintAnnouncement = 38173, PeerToPeerOrderEvents = 38383, GroupMetadata = 39000, SimpleGroupAdmins = 39001, SimpleGroupMembers = 39002, SimpleGroupRoles = 39003, SimpleGroupLiveKitParticipants = 39004, StarterPacks = 39089, MediaStarterPacks = 39092, WebBookmarks = 39701, fakejson_exports, nip42_exports, _WebSocket, M = 256, HLL_HEX_LENGTH, utf8Encoder2, _WebSocket2, nip19_exports, NostrTypeGuard, Bech32MaxSize = 5000, BECH32_REGEX, nip04_exports, nip05_exports, NIP05_REGEX, isNip05 = (value) => NIP05_REGEX.test(value || ""), _fetch, nip10_exports, nip11_exports, _fetch2, nip13_exports, nip17_exports, nip59_exports, nip44_exports, minPlaintextSize = 1, maxPlaintextSize = 4294967295, extendedPrefixThreshold = 65536, v2, TWO_DAYS, now = () => Math.round(Date.now() / 1000), randomNow = () => Math.round(now() - Math.random() * TWO_DAYS), nip44ConversationKey = (privateKey, publicKey) => getConversationKey(privateKey, publicKey), nip44Encrypt = (data, privateKey, publicKey) => encrypt22(JSON.stringify(data), nip44ConversationKey(privateKey, publicKey)), nip44Decrypt = (data, privateKey) => JSON.parse(decrypt22(data.content, nip44ConversationKey(privateKey, data.pubkey))), unwrapEvent2, unwrapManyEvents2, nip18_exports, nip21_exports, NOSTR_URI_REGEX, nip22_exports, nip25_exports, nip27_exports, noCharacter, noURLCharacter, MAX_HASHTAG_LENGTH = 42, nip28_exports, channelCreateEvent = (t, privateKey) => {
  let content;
  if (typeof t.content === "object") {
    content = JSON.stringify(t.content);
  } else if (typeof t.content === "string") {
    content = t.content;
  } else {
    return;
  }
  return finalizeEvent({
    kind: ChannelCreation,
    tags: [...t.tags ?? []],
    content,
    created_at: t.created_at
  }, privateKey);
}, channelMetadataEvent = (t, privateKey) => {
  let content;
  if (typeof t.content === "object") {
    content = JSON.stringify(t.content);
  } else if (typeof t.content === "string") {
    content = t.content;
  } else {
    return;
  }
  return finalizeEvent({
    kind: ChannelMetadata,
    tags: [["e", t.channel_create_event_id], ...t.tags ?? []],
    content,
    created_at: t.created_at
  }, privateKey);
}, channelMessageEvent = (t, privateKey) => {
  const tags = [["e", t.channel_create_event_id, t.relay_url, "root"]];
  if (t.reply_to_channel_message_event_id) {
    tags.push(["e", t.reply_to_channel_message_event_id, t.relay_url, "reply"]);
  }
  return finalizeEvent({
    kind: ChannelMessage,
    tags: [...tags, ...t.tags ?? []],
    content: t.content,
    created_at: t.created_at
  }, privateKey);
}, channelHideMessageEvent = (t, privateKey) => {
  let content;
  if (typeof t.content === "object") {
    content = JSON.stringify(t.content);
  } else if (typeof t.content === "string") {
    content = t.content;
  } else {
    return;
  }
  return finalizeEvent({
    kind: ChannelHideMessage,
    tags: [["e", t.channel_message_event_id], ...t.tags ?? []],
    content,
    created_at: t.created_at
  }, privateKey);
}, channelMuteUserEvent = (t, privateKey) => {
  let content;
  if (typeof t.content === "object") {
    content = JSON.stringify(t.content);
  } else if (typeof t.content === "string") {
    content = t.content;
  } else {
    return;
  }
  return finalizeEvent({
    kind: ChannelMuteUser,
    tags: [["p", t.pubkey_to_mute], ...t.tags ?? []],
    content,
    created_at: t.created_at
  }, privateKey);
}, nip30_exports, EMOJI_SHORTCODE_REGEX, regex = () => new RegExp(`\\B${EMOJI_SHORTCODE_REGEX.source}\\B`, "g"), nip39_exports, _fetch3, nip47_exports, nip54_exports, nip57_exports, _fetch4, nip77_exports, PROTOCOL_VERSION = 97, ID_SIZE = 32, FINGERPRINT_SIZE = 16, Mode, WrappedBuffer = class {
  _raw;
  length;
  constructor(buffer) {
    if (typeof buffer === "number") {
      this._raw = new Uint8Array(buffer);
      this.length = 0;
    } else if (buffer instanceof Uint8Array) {
      this._raw = new Uint8Array(buffer);
      this.length = buffer.length;
    } else {
      this._raw = new Uint8Array(512);
      this.length = 0;
    }
  }
  unwrap() {
    return this._raw.subarray(0, this.length);
  }
  get capacity() {
    return this._raw.byteLength;
  }
  extend(buf) {
    if (buf instanceof WrappedBuffer)
      buf = buf.unwrap();
    if (typeof buf.length !== "number")
      throw Error("bad length");
    const targetSize = buf.length + this.length;
    if (this.capacity < targetSize) {
      const oldRaw = this._raw;
      const newCapacity = Math.max(this.capacity * 2, targetSize);
      this._raw = new Uint8Array(newCapacity);
      this._raw.set(oldRaw);
    }
    this._raw.set(buf, this.length);
    this.length += buf.length;
  }
  shift() {
    const first = this._raw[0];
    this._raw = this._raw.subarray(1);
    this.length--;
    return first;
  }
  shiftN(n = 1) {
    const firstSubarray = this._raw.subarray(0, n);
    this._raw = this._raw.subarray(n);
    this.length -= n;
    return firstSubarray;
  }
}, Accumulator = class {
  buf;
  constructor() {
    this.setToZero();
  }
  setToZero() {
    this.buf = new Uint8Array(ID_SIZE);
  }
  add(otherBuf) {
    let currCarry = 0, nextCarry = 0;
    let p = new DataView(this.buf.buffer);
    let po = new DataView(otherBuf.buffer);
    for (let i2 = 0;i2 < 8; i2++) {
      let offset = i2 * 4;
      let orig = p.getUint32(offset, true);
      let otherV = po.getUint32(offset, true);
      let next = orig;
      next += currCarry;
      next += otherV;
      if (next > 4294967295)
        nextCarry = 1;
      p.setUint32(offset, next & 4294967295, true);
      currCarry = nextCarry;
      nextCarry = 0;
    }
  }
  negate() {
    let p = new DataView(this.buf.buffer);
    for (let i2 = 0;i2 < 8; i2++) {
      let offset = i2 * 4;
      p.setUint32(offset, ~p.getUint32(offset, true));
    }
    let one = new Uint8Array(ID_SIZE);
    one[0] = 1;
    this.add(one);
  }
  getFingerprint(n) {
    let input = new WrappedBuffer;
    input.extend(this.buf);
    input.extend(encodeVarInt(n));
    let hash = sha256(input.unwrap());
    return hash.subarray(0, FINGERPRINT_SIZE);
  }
}, NegentropyStorageVector = class {
  items;
  sealed;
  constructor() {
    this.items = [];
    this.sealed = false;
  }
  insert(timestamp, id) {
    if (this.sealed)
      throw Error("already sealed");
    const idb = hexToBytes(id);
    if (idb.byteLength !== ID_SIZE)
      throw Error("bad id size for added item");
    this.items.push({ timestamp, id: idb });
  }
  seal() {
    if (this.sealed)
      throw Error("already sealed");
    this.sealed = true;
    this.items.sort(itemCompare);
    for (let i2 = 1;i2 < this.items.length; i2++) {
      if (itemCompare(this.items[i2 - 1], this.items[i2]) === 0)
        throw Error("duplicate item inserted");
    }
  }
  unseal() {
    this.sealed = false;
  }
  size() {
    this._checkSealed();
    return this.items.length;
  }
  getItem(i2) {
    this._checkSealed();
    if (i2 >= this.items.length)
      throw Error("out of range");
    return this.items[i2];
  }
  iterate(begin, end, cb) {
    this._checkSealed();
    this._checkBounds(begin, end);
    for (let i2 = begin;i2 < end; ++i2) {
      if (!cb(this.items[i2], i2))
        break;
    }
  }
  findLowerBound(begin, end, bound) {
    this._checkSealed();
    this._checkBounds(begin, end);
    return this._binarySearch(this.items, begin, end, (a) => itemCompare(a, bound) < 0);
  }
  fingerprint(begin, end) {
    let out = new Accumulator;
    out.setToZero();
    this.iterate(begin, end, (item) => {
      out.add(item.id);
      return true;
    });
    return out.getFingerprint(end - begin);
  }
  _checkSealed() {
    if (!this.sealed)
      throw Error("not sealed");
  }
  _checkBounds(begin, end) {
    if (begin > end || end > this.items.length)
      throw Error("bad range");
  }
  _binarySearch(arr, first, last, cmp) {
    let count = last - first;
    while (count > 0) {
      let it = first;
      let step = Math.floor(count / 2);
      it += step;
      if (cmp(arr[it])) {
        first = ++it;
        count -= step + 1;
      } else {
        count = step;
      }
    }
    return first;
  }
}, Negentropy = class {
  storage;
  frameSizeLimit;
  lastTimestampIn;
  lastTimestampOut;
  constructor(storage, frameSizeLimit = 60000) {
    if (frameSizeLimit < 4096)
      throw Error("frameSizeLimit too small");
    this.storage = storage;
    this.frameSizeLimit = frameSizeLimit;
    this.lastTimestampIn = 0;
    this.lastTimestampOut = 0;
  }
  _bound(timestamp, id) {
    return { timestamp, id: id || new Uint8Array(0) };
  }
  initiate() {
    let output = new WrappedBuffer;
    output.extend(new Uint8Array([PROTOCOL_VERSION]));
    this.splitRange(0, this.storage.size(), this._bound(Number.MAX_VALUE), output);
    return bytesToHex(output.unwrap());
  }
  reconcile(queryMsg, onhave, onneed) {
    const query = new WrappedBuffer(hexToBytes(queryMsg));
    this.lastTimestampIn = this.lastTimestampOut = 0;
    let fullOutput = new WrappedBuffer;
    fullOutput.extend(new Uint8Array([PROTOCOL_VERSION]));
    let protocolVersion = getByte(query);
    if (protocolVersion < 96 || protocolVersion > 111)
      throw Error("invalid negentropy protocol version byte");
    if (protocolVersion !== PROTOCOL_VERSION) {
      throw Error("unsupported negentropy protocol version requested: " + (protocolVersion - 96));
    }
    let storageSize = this.storage.size();
    let prevBound = this._bound(0);
    let prevIndex = 0;
    let skip = false;
    while (query.length !== 0) {
      let o = new WrappedBuffer;
      let doSkip = () => {
        if (skip) {
          skip = false;
          o.extend(this.encodeBound(prevBound));
          o.extend(encodeVarInt(Mode.Skip));
        }
      };
      let currBound = this.decodeBound(query);
      let mode = decodeVarInt(query);
      let lower = prevIndex;
      let upper = this.storage.findLowerBound(prevIndex, storageSize, currBound);
      if (mode === Mode.Skip) {
        skip = true;
      } else if (mode === Mode.Fingerprint) {
        let theirFingerprint = getBytes(query, FINGERPRINT_SIZE);
        let ourFingerprint = this.storage.fingerprint(lower, upper);
        if (compareUint8Array(theirFingerprint, ourFingerprint) !== 0) {
          doSkip();
          this.splitRange(lower, upper, currBound, o);
        } else {
          skip = true;
        }
      } else if (mode === Mode.IdList) {
        let numIds = decodeVarInt(query);
        let theirElems = {};
        for (let i2 = 0;i2 < numIds; i2++) {
          let e = getBytes(query, ID_SIZE);
          theirElems[bytesToHex(e)] = e;
        }
        skip = true;
        this.storage.iterate(lower, upper, (item) => {
          let k = item.id;
          const id = bytesToHex(k);
          if (!theirElems[id]) {
            onhave?.(id);
          } else {
            delete theirElems[bytesToHex(k)];
          }
          return true;
        });
        if (onneed) {
          for (let v of Object.values(theirElems)) {
            onneed(bytesToHex(v));
          }
        }
      } else {
        throw Error("unexpected mode");
      }
      if (this.exceededFrameSizeLimit(fullOutput.length + o.length)) {
        let remainingFingerprint = this.storage.fingerprint(upper, storageSize);
        fullOutput.extend(this.encodeBound(this._bound(Number.MAX_VALUE)));
        fullOutput.extend(encodeVarInt(Mode.Fingerprint));
        fullOutput.extend(remainingFingerprint);
        break;
      } else {
        fullOutput.extend(o);
      }
      prevIndex = upper;
      prevBound = currBound;
    }
    return fullOutput.length === 1 ? null : bytesToHex(fullOutput.unwrap());
  }
  splitRange(lower, upper, upperBound, o) {
    let numElems = upper - lower;
    let buckets = 16;
    if (numElems < buckets * 2) {
      o.extend(this.encodeBound(upperBound));
      o.extend(encodeVarInt(Mode.IdList));
      o.extend(encodeVarInt(numElems));
      this.storage.iterate(lower, upper, (item) => {
        o.extend(item.id);
        return true;
      });
    } else {
      let itemsPerBucket = Math.floor(numElems / buckets);
      let bucketsWithExtra = numElems % buckets;
      let curr = lower;
      for (let i2 = 0;i2 < buckets; i2++) {
        let bucketSize = itemsPerBucket + (i2 < bucketsWithExtra ? 1 : 0);
        let ourFingerprint = this.storage.fingerprint(curr, curr + bucketSize);
        curr += bucketSize;
        let nextBound;
        if (curr === upper) {
          nextBound = upperBound;
        } else {
          let prevItem;
          let currItem;
          this.storage.iterate(curr - 1, curr + 1, (item, index) => {
            if (index === curr - 1)
              prevItem = item;
            else
              currItem = item;
            return true;
          });
          nextBound = this.getMinimalBound(prevItem, currItem);
        }
        o.extend(this.encodeBound(nextBound));
        o.extend(encodeVarInt(Mode.Fingerprint));
        o.extend(ourFingerprint);
      }
    }
  }
  exceededFrameSizeLimit(n) {
    return n > this.frameSizeLimit - 200;
  }
  decodeTimestampIn(encoded) {
    let timestamp = decodeVarInt(encoded);
    timestamp = timestamp === 0 ? Number.MAX_VALUE : timestamp - 1;
    if (this.lastTimestampIn === Number.MAX_VALUE || timestamp === Number.MAX_VALUE) {
      this.lastTimestampIn = Number.MAX_VALUE;
      return Number.MAX_VALUE;
    }
    timestamp += this.lastTimestampIn;
    this.lastTimestampIn = timestamp;
    return timestamp;
  }
  decodeBound(encoded) {
    let timestamp = this.decodeTimestampIn(encoded);
    let len = decodeVarInt(encoded);
    if (len > ID_SIZE)
      throw Error("bound key too long");
    let id = getBytes(encoded, len);
    return { timestamp, id };
  }
  encodeTimestampOut(timestamp) {
    if (timestamp === Number.MAX_VALUE) {
      this.lastTimestampOut = Number.MAX_VALUE;
      return encodeVarInt(0);
    }
    let temp = timestamp;
    timestamp -= this.lastTimestampOut;
    this.lastTimestampOut = temp;
    return encodeVarInt(timestamp + 1);
  }
  encodeBound(key) {
    let output = new WrappedBuffer;
    output.extend(this.encodeTimestampOut(key.timestamp));
    output.extend(encodeVarInt(key.id.length));
    output.extend(key.id);
    return output;
  }
  getMinimalBound(prev, curr) {
    if (curr.timestamp !== prev.timestamp) {
      return this._bound(curr.timestamp);
    } else {
      let sharedPrefixBytes = 0;
      let currKey = curr.id;
      let prevKey = prev.id;
      for (let i2 = 0;i2 < ID_SIZE; i2++) {
        if (currKey[i2] !== prevKey[i2])
          break;
        sharedPrefixBytes++;
      }
      return this._bound(curr.timestamp, curr.id.subarray(0, sharedPrefixBytes + 1));
    }
  }
}, NegentropySync = class {
  relay;
  storage;
  neg;
  filter;
  subscription;
  onhave;
  onneed;
  constructor(relay, storage, filter, params = {}) {
    this.relay = relay;
    this.storage = storage;
    this.neg = new Negentropy(storage);
    this.onhave = params.onhave;
    this.onneed = params.onneed;
    this.filter = filter;
    this.subscription = this.relay.prepareSubscription([{}], { label: params.label || "negentropy" });
    this.subscription.oncustom = (data) => {
      switch (data[0]) {
        case "NEG-MSG": {
          if (data.length < 3) {
            console.warn(`got invalid NEG-MSG from ${this.relay.url}: ${data}`);
          }
          try {
            const response = this.neg.reconcile(data[2], this.onhave, this.onneed);
            if (response) {
              this.relay.send(`["NEG-MSG", "${this.subscription.id}", "${response}"]`);
            } else {
              this.close();
              params.onclose?.();
            }
          } catch (error) {
            console.error("negentropy reconcile error:", error);
            params?.onclose?.(`reconcile error: ${error}`);
          }
          break;
        }
        case "NEG-CLOSE": {
          const reason = data[2];
          console.warn("negentropy error:", reason);
          params.onclose?.(reason);
          break;
        }
        case "NEG-ERR": {
          params.onclose?.();
        }
      }
    };
  }
  async start() {
    const initMsg = this.neg.initiate();
    this.relay.send(`["NEG-OPEN","${this.subscription.id}",${JSON.stringify(this.filter)},"${initMsg}"]`);
  }
  close() {
    this.relay.send(`["NEG-CLOSE","${this.subscription.id}"]`);
    this.subscription.close();
  }
}, nip98_exports, _authorizationScheme = "Nostr ";
var init_esm = __esm(() => {
  init_secp256k1();
  init_utils();
  init_utils();
  init_sha2();
  init_utils();
  init_base();
  init_utils();
  init_secp256k1();
  init_aes();
  init_base();
  init_utils();
  init_sha2();
  init_chacha();
  init_utils3();
  init_secp256k1();
  init_hkdf();
  init_hmac();
  init_sha2();
  init_utils();
  init_base();
  init_base();
  init_utils();
  init_sha2();
  init_sha2();
  init_utils();
  init_base();
  __defProp2 = Object.defineProperty;
  utils_exports = {};
  __export2(utils_exports, {
    binarySearch: () => binarySearch,
    bytesToHex: () => bytesToHex,
    hexToBytes: () => hexToBytes,
    insertEventIntoAscendingList: () => insertEventIntoAscendingList,
    insertEventIntoDescendingList: () => insertEventIntoDescendingList,
    isHex32: () => isHex32,
    mergeReverseSortedLists: () => mergeReverseSortedLists,
    normalizeURL: () => normalizeURL,
    utf8Decoder: () => utf8Decoder,
    utf8Encoder: () => utf8Encoder
  });
  utf8Decoder = new TextDecoder("utf-8");
  utf8Encoder = new TextEncoder;
  verifiedSymbol = Symbol("verified");
  i = new JS;
  generateSecretKey = i.generateSecretKey;
  getPublicKey = i.getPublicKey;
  finalizeEvent = i.finalizeEvent;
  verifyEvent = i.verifyEvent;
  kinds_exports = {};
  __export2(kinds_exports, {
    AIEmbeddings: () => AIEmbeddings,
    AppCurationSet: () => AppCurationSet,
    Application: () => Application,
    AuthoredPodcasts: () => AuthoredPodcasts,
    BadgeAward: () => BadgeAward,
    BadgeDefinition: () => BadgeDefinition,
    Bid: () => Bid,
    BidConfirmation: () => BidConfirmation,
    BlobsAuth: () => BlobsAuth,
    BlockedRelaysList: () => BlockedRelaysList,
    BlossomServerList: () => BlossomServerList,
    BookmarkList: () => BookmarkList,
    Bookmarksets: () => Bookmarksets,
    Calendar: () => Calendar,
    CalendarEventRSVP: () => CalendarEventRSVP,
    CashuMintAnnouncement: () => CashuMintAnnouncement,
    CashuWalletEvent: () => CashuWalletEvent,
    CashuWalletHistory: () => CashuWalletHistory,
    CashuWalletTokens: () => CashuWalletTokens,
    ChannelCreation: () => ChannelCreation,
    ChannelHideMessage: () => ChannelHideMessage,
    ChannelMessage: () => ChannelMessage,
    ChannelMetadata: () => ChannelMetadata,
    ChannelMuteUser: () => ChannelMuteUser,
    ChatMessage: () => ChatMessage,
    Chess: () => Chess,
    ClassifiedListing: () => ClassifiedListing,
    ClientAuth: () => ClientAuth,
    CodeSnippet: () => CodeSnippet,
    CoinjoinPool: () => CoinjoinPool,
    Comment: () => Comment,
    CommunitiesList: () => CommunitiesList,
    CommunityDefinition: () => CommunityDefinition,
    CommunityPostApproval: () => CommunityPostApproval,
    ConferenceEvent: () => ConferenceEvent,
    Contacts: () => Contacts,
    CreateOrUpdateProduct: () => CreateOrUpdateProduct,
    CreateOrUpdateStall: () => CreateOrUpdateStall,
    CuratedVideoSets: () => CuratedVideoSets,
    Curationsets: () => Curationsets,
    Date: () => Date2,
    DecoupledEncryptionKeyDistribution: () => DecoupledEncryptionKeyDistribution,
    DecoupledKeyAnnouncement: () => DecoupledKeyAnnouncement,
    DecoupledKeyClientAnnouncement: () => DecoupledKeyClientAnnouncement,
    DirectMessageRelaysList: () => DirectMessageRelaysList,
    DraftClassifiedListing: () => DraftClassifiedListing,
    DraftEvent: () => DraftEvent,
    DraftLong: () => DraftLong,
    Emojisets: () => Emojisets,
    EncryptedDirectMessage: () => EncryptedDirectMessage,
    EventDeletion: () => EventDeletion,
    FavoriteFollowSets: () => FavoriteFollowSets,
    FavoritePodcasts: () => FavoritePodcasts,
    FavoriteRelays: () => FavoriteRelays,
    FedimintAnnouncement: () => FedimintAnnouncement,
    Feed: () => Feed,
    FileMessage: () => FileMessage,
    FileMetadata: () => FileMetadata,
    FileServerPreference: () => FileServerPreference,
    Followsets: () => Followsets,
    ForumThread: () => ForumThread,
    GenericRepost: () => GenericRepost,
    Genericlists: () => Genericlists,
    GeocacheListing: () => GeocacheListing,
    GeocacheLog: () => GeocacheLog,
    GeocacheLogEntry: () => GeocacheLogEntry,
    GeocacheProofOfFind: () => GeocacheProofOfFind,
    GiftWrap: () => GiftWrap,
    GitPullRequest: () => GitPullRequest,
    GitPullRequestUpdate: () => GitPullRequestUpdate,
    GoodWikiAuthorList: () => GoodWikiAuthorList,
    GoodWikiRelayList: () => GoodWikiRelayList,
    GroupMetadata: () => GroupMetadata,
    HTTPAuth: () => HTTPAuth,
    Handlerinformation: () => Handlerinformation,
    Handlerrecommendation: () => Handlerrecommendation,
    Highlights: () => Highlights,
    InteractiveRoom: () => InteractiveRoom,
    InterestsList: () => InterestsList,
    Interestsets: () => Interestsets,
    Issue: () => Issue,
    JobFeedback: () => JobFeedback,
    JobRequest: () => JobRequest,
    JobResult: () => JobResult,
    Label: () => Label,
    LegacyNsiteFile: () => LegacyNsiteFile,
    LightningPubRPC: () => LightningPubRPC,
    LinkSet: () => LinkSet,
    LiveChatMessage: () => LiveChatMessage,
    LiveEvent: () => LiveEvent,
    LongFormArticle: () => LongFormArticle,
    MarketplaceUI: () => MarketplaceUI,
    MediaFollows: () => MediaFollows,
    MediaStarterPacks: () => MediaStarterPacks,
    MergeRequests: () => MergeRequests,
    Metadata: () => Metadata,
    ModularArticleContent: () => ModularArticleContent,
    ModularArticleHeader: () => ModularArticleHeader,
    MuteSets: () => MuteSets,
    Mutelist: () => Mutelist,
    NWCWalletInfo: () => NWCWalletInfo,
    NWCWalletRequest: () => NWCWalletRequest,
    NWCWalletResponse: () => NWCWalletResponse,
    NormalVideo: () => NormalVideo,
    NostrConnect: () => NostrConnect,
    NsiteNamed: () => NsiteNamed,
    NsiteRoot: () => NsiteRoot,
    NutZap: () => NutZap,
    NutZapInfo: () => NutZapInfo,
    OpenTimestamps: () => OpenTimestamps,
    Patch: () => Patch,
    PeerToPeerOrderEvents: () => PeerToPeerOrderEvents,
    Photo: () => Photo,
    Pinlist: () => Pinlist,
    PodcastEpisode: () => PodcastEpisode,
    PodcastMetadata: () => PodcastMetadata,
    Poll: () => Poll,
    PollResponse: () => PollResponse,
    PrivateDirectMessage: () => PrivateDirectMessage,
    PrivateEventRelayList: () => PrivateEventRelayList,
    ProblemTracker: () => ProblemTracker,
    ProductSoldAsAuction: () => ProductSoldAsAuction,
    ProfileBadges: () => ProfileBadges,
    ProxyAnnouncement: () => ProxyAnnouncement,
    PublicChatsList: () => PublicChatsList,
    PublicMessage: () => PublicMessage,
    Reaction: () => Reaction,
    ReactionToWebsite: () => ReactionToWebsite,
    RecommendRelay: () => RecommendRelay,
    Redirects: () => Redirects,
    RelayDiscovery: () => RelayDiscovery,
    RelayList: () => RelayList,
    RelayMonitorAnnouncement: () => RelayMonitorAnnouncement,
    RelayReview: () => RelayReview,
    RelayReviews: () => RelayReviews,
    Relaysets: () => Relaysets,
    ReleaseArtifactSets: () => ReleaseArtifactSets,
    Reply: () => Reply,
    Report: () => Report,
    Reporting: () => Reporting,
    RepositoryAnnouncement: () => RepositoryAnnouncement,
    RepositoryState: () => RepositoryState,
    Repost: () => Repost,
    ReservedCashuWalletTokens: () => ReservedCashuWalletTokens,
    RoomPresence: () => RoomPresence,
    Scroll: () => Scroll,
    Seal: () => Seal,
    SearchRelaysList: () => SearchRelaysList,
    ShortTextNote: () => ShortTextNote,
    ShortVideo: () => ShortVideo,
    SimpleGroupAdmins: () => SimpleGroupAdmins,
    SimpleGroupCreateGroup: () => SimpleGroupCreateGroup,
    SimpleGroupCreateInvite: () => SimpleGroupCreateInvite,
    SimpleGroupDeleteEvent: () => SimpleGroupDeleteEvent,
    SimpleGroupDeleteGroup: () => SimpleGroupDeleteGroup,
    SimpleGroupEditMetadata: () => SimpleGroupEditMetadata,
    SimpleGroupJoinRequest: () => SimpleGroupJoinRequest,
    SimpleGroupLeaveRequest: () => SimpleGroupLeaveRequest,
    SimpleGroupList: () => SimpleGroupList,
    SimpleGroupLiveKitParticipants: () => SimpleGroupLiveKitParticipants,
    SimpleGroupMembers: () => SimpleGroupMembers,
    SimpleGroupPutUser: () => SimpleGroupPutUser,
    SimpleGroupRemoveUser: () => SimpleGroupRemoveUser,
    SimpleGroupReply: () => SimpleGroupReply,
    SimpleGroupRoles: () => SimpleGroupRoles,
    SimpleGroupThreadedReply: () => SimpleGroupThreadedReply,
    SlideSet: () => SlideSet,
    SoftwareApplication: () => SoftwareApplication,
    StarterPacks: () => StarterPacks,
    StatusApplied: () => StatusApplied,
    StatusClosed: () => StatusClosed,
    StatusDraft: () => StatusDraft,
    StatusOpen: () => StatusOpen,
    TidalLogin: () => TidalLogin,
    Time: () => Time,
    Torrent: () => Torrent,
    TorrentComment: () => TorrentComment,
    TransportMethodAnnouncement: () => TransportMethodAnnouncement,
    UserEmojiList: () => UserEmojiList,
    UserGraspList: () => UserGraspList,
    UserStatuses: () => UserStatuses,
    VideoViewEvent: () => VideoViewEvent,
    Voice: () => Voice,
    VoiceComment: () => VoiceComment,
    WebBookmarks: () => WebBookmarks,
    WikiArticle: () => WikiArticle,
    Zap: () => Zap,
    ZapGoal: () => ZapGoal,
    ZapRequest: () => ZapRequest,
    classifyKind: () => classifyKind,
    isAddressableKind: () => isAddressableKind,
    isEphemeralKind: () => isEphemeralKind,
    isKind: () => isKind,
    isRegularKind: () => isRegularKind,
    isReplaceableKind: () => isReplaceableKind
  });
  fakejson_exports = {};
  __export2(fakejson_exports, {
    getHex64: () => getHex64,
    getInt: () => getInt,
    getSubscriptionId: () => getSubscriptionId,
    matchEventId: () => matchEventId,
    matchEventKind: () => matchEventKind,
    matchEventPubkey: () => matchEventPubkey
  });
  nip42_exports = {};
  __export2(nip42_exports, {
    makeAuthEvent: () => makeAuthEvent
  });
  try {
    _WebSocket = WebSocket;
  } catch {}
  HLL_HEX_LENGTH = M * 2;
  utf8Encoder2 = new TextEncoder;
  try {
    _WebSocket2 = WebSocket;
  } catch {}
  nip19_exports = {};
  __export2(nip19_exports, {
    BECH32_REGEX: () => BECH32_REGEX,
    Bech32MaxSize: () => Bech32MaxSize,
    NostrTypeGuard: () => NostrTypeGuard,
    decode: () => decode,
    decodeNostrURI: () => decodeNostrURI,
    encodeBytes: () => encodeBytes,
    naddrEncode: () => naddrEncode,
    neventEncode: () => neventEncode,
    noteEncode: () => noteEncode,
    nprofileEncode: () => nprofileEncode,
    npubEncode: () => npubEncode,
    nsecEncode: () => nsecEncode
  });
  NostrTypeGuard = {
    isNProfile: (value) => /^nprofile1[a-z\d]+$/.test(value || ""),
    isNEvent: (value) => /^nevent1[a-z\d]+$/.test(value || ""),
    isNAddr: (value) => /^naddr1[a-z\d]+$/.test(value || ""),
    isNSec: (value) => /^nsec1[a-z\d]{58}$/.test(value || ""),
    isNPub: (value) => /^npub1[a-z\d]{58}$/.test(value || ""),
    isNote: (value) => /^note1[a-z\d]+$/.test(value || ""),
    isNcryptsec: (value) => /^ncryptsec1[a-z\d]+$/.test(value || "")
  };
  BECH32_REGEX = /[\x21-\x7E]{1,83}1[023456789acdefghjklmnpqrstuvwxyz]{6,}/;
  nip04_exports = {};
  __export2(nip04_exports, {
    decrypt: () => decrypt2,
    encrypt: () => encrypt2
  });
  nip05_exports = {};
  __export2(nip05_exports, {
    NIP05_REGEX: () => NIP05_REGEX,
    isNip05: () => isNip05,
    isValid: () => isValid,
    queryProfile: () => queryProfile,
    searchDomain: () => searchDomain,
    useFetchImplementation: () => useFetchImplementation
  });
  NIP05_REGEX = /^(?:([\w.+-]+)@)?([\w_-]+(\.[\w_-]+)+)$/;
  try {
    _fetch = fetch;
  } catch (_) {}
  nip10_exports = {};
  __export2(nip10_exports, {
    parse: () => parse
  });
  nip11_exports = {};
  __export2(nip11_exports, {
    fetchRelayInformation: () => fetchRelayInformation,
    useFetchImplementation: () => useFetchImplementation2
  });
  try {
    _fetch2 = fetch;
  } catch {}
  nip13_exports = {};
  __export2(nip13_exports, {
    getPow: () => getPow,
    minePow: () => minePow
  });
  nip17_exports = {};
  __export2(nip17_exports, {
    unwrapEvent: () => unwrapEvent2,
    unwrapManyEvents: () => unwrapManyEvents2,
    wrapEvent: () => wrapEvent2,
    wrapManyEvents: () => wrapManyEvents2
  });
  nip59_exports = {};
  __export2(nip59_exports, {
    createRumor: () => createRumor,
    createSeal: () => createSeal,
    createWrap: () => createWrap,
    unwrapEvent: () => unwrapEvent,
    unwrapManyEvents: () => unwrapManyEvents,
    wrapEvent: () => wrapEvent,
    wrapManyEvents: () => wrapManyEvents
  });
  nip44_exports = {};
  __export2(nip44_exports, {
    decrypt: () => decrypt22,
    encrypt: () => encrypt22,
    getConversationKey: () => getConversationKey,
    v2: () => v2
  });
  v2 = {
    utils: {
      getConversationKey,
      calcPaddedLen,
      pad,
      unpad
    },
    encrypt: encrypt22,
    decrypt: decrypt22
  };
  TWO_DAYS = 2 * 24 * 60 * 60;
  unwrapEvent2 = unwrapEvent;
  unwrapManyEvents2 = unwrapManyEvents;
  nip18_exports = {};
  __export2(nip18_exports, {
    finishRepostEvent: () => finishRepostEvent,
    getRepostedEvent: () => getRepostedEvent,
    getRepostedEventPointer: () => getRepostedEventPointer
  });
  nip21_exports = {};
  __export2(nip21_exports, {
    NOSTR_URI_REGEX: () => NOSTR_URI_REGEX,
    parse: () => parse2,
    test: () => test
  });
  NOSTR_URI_REGEX = new RegExp(`nostr:(${BECH32_REGEX.source})`);
  nip22_exports = {};
  __export2(nip22_exports, {
    parse: () => parse3
  });
  nip25_exports = {};
  __export2(nip25_exports, {
    finishReactionEvent: () => finishReactionEvent,
    getReactedEventPointer: () => getReactedEventPointer
  });
  nip27_exports = {};
  __export2(nip27_exports, {
    parse: () => parse4
  });
  noCharacter = /\W/m;
  noURLCharacter = /[^\w\/] |[^\w\/]$|$|,| /m;
  nip28_exports = {};
  __export2(nip28_exports, {
    channelCreateEvent: () => channelCreateEvent,
    channelHideMessageEvent: () => channelHideMessageEvent,
    channelMessageEvent: () => channelMessageEvent,
    channelMetadataEvent: () => channelMetadataEvent,
    channelMuteUserEvent: () => channelMuteUserEvent
  });
  nip30_exports = {};
  __export2(nip30_exports, {
    EMOJI_SHORTCODE_REGEX: () => EMOJI_SHORTCODE_REGEX,
    matchAll: () => matchAll,
    regex: () => regex,
    replaceAll: () => replaceAll
  });
  EMOJI_SHORTCODE_REGEX = /:(\w+):/;
  nip39_exports = {};
  __export2(nip39_exports, {
    useFetchImplementation: () => useFetchImplementation3,
    validateGithub: () => validateGithub
  });
  try {
    _fetch3 = fetch;
  } catch {}
  nip47_exports = {};
  __export2(nip47_exports, {
    makeNwcRequestEvent: () => makeNwcRequestEvent,
    parseConnectionString: () => parseConnectionString
  });
  nip54_exports = {};
  __export2(nip54_exports, {
    normalizeIdentifier: () => normalizeIdentifier
  });
  nip57_exports = {};
  __export2(nip57_exports, {
    getSatoshisAmountFromBolt11: () => getSatoshisAmountFromBolt11,
    getZapEndpoint: () => getZapEndpoint,
    makeZapReceipt: () => makeZapReceipt,
    makeZapRequest: () => makeZapRequest,
    useFetchImplementation: () => useFetchImplementation4,
    validateZapRequest: () => validateZapRequest
  });
  try {
    _fetch4 = fetch;
  } catch {}
  nip77_exports = {};
  __export2(nip77_exports, {
    Negentropy: () => Negentropy,
    NegentropyStorageVector: () => NegentropyStorageVector,
    NegentropySync: () => NegentropySync
  });
  Mode = {
    Skip: 0,
    Fingerprint: 1,
    IdList: 2
  };
  nip98_exports = {};
  __export2(nip98_exports, {
    getToken: () => getToken,
    hashPayload: () => hashPayload,
    unpackEventFromToken: () => unpackEventFromToken,
    validateEvent: () => validateEvent2,
    validateEventKind: () => validateEventKind,
    validateEventMethodTag: () => validateEventMethodTag,
    validateEventPayloadTag: () => validateEventPayloadTag,
    validateEventTimestamp: () => validateEventTimestamp,
    validateEventUrlTag: () => validateEventUrlTag,
    validateToken: () => validateToken
  });
});

// node_modules/@noble/hashes/esm/utils.js
function isBytes4(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
}
function abytes4(b, ...lengths) {
  if (!isBytes4(b))
    throw new Error("Uint8Array expected");
  if (lengths.length > 0 && !lengths.includes(b.length))
    throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
}
function aexists3(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("Hash instance has been destroyed");
  if (checkFinished && instance.finished)
    throw new Error("Hash#digest() has already been called");
}
function aoutput3(out, instance) {
  abytes4(out);
  const min = instance.outputLen;
  if (out.length < min) {
    throw new Error("digestInto() expects output buffer of length at least " + min);
  }
}
function clean3(...arrays) {
  for (let i = 0;i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView3(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
function rotr2(word, shift) {
  return word << 32 - shift | word >>> shift;
}
function bytesToHex3(bytes) {
  abytes4(bytes);
  if (hasHexBuiltin3)
    return bytes.toHex();
  let hex = "";
  for (let i = 0;i < bytes.length; i++) {
    hex += hexes2[bytes[i]];
  }
  return hex;
}
function asciiToBase162(ch) {
  if (ch >= asciis2._0 && ch <= asciis2._9)
    return ch - asciis2._0;
  if (ch >= asciis2.A && ch <= asciis2.F)
    return ch - (asciis2.A - 10);
  if (ch >= asciis2.a && ch <= asciis2.f)
    return ch - (asciis2.a - 10);
  return;
}
function hexToBytes2(hex) {
  if (typeof hex !== "string")
    throw new Error("hex string expected, got " + typeof hex);
  if (hasHexBuiltin3)
    return Uint8Array.fromHex(hex);
  const hl = hex.length;
  const al = hl / 2;
  if (hl % 2)
    throw new Error("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0;ai < al; ai++, hi += 2) {
    const n1 = asciiToBase162(hex.charCodeAt(hi));
    const n2 = asciiToBase162(hex.charCodeAt(hi + 1));
    if (n1 === undefined || n2 === undefined) {
      const char = hex[hi] + hex[hi + 1];
      throw new Error('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function utf8ToBytes(str) {
  if (typeof str !== "string")
    throw new Error("string expected");
  return new Uint8Array(new TextEncoder().encode(str));
}
function toBytes(data) {
  if (typeof data === "string")
    data = utf8ToBytes(data);
  abytes4(data);
  return data;
}

class Hash {
}
function createHasher2(hashCons) {
  const hashC = (msg) => hashCons().update(toBytes(msg)).digest();
  const tmp = hashCons();
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.create = () => hashCons();
  return hashC;
}
var hasHexBuiltin3, hexes2, asciis2;
var init_utils4 = __esm(() => {
  /*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
  hasHexBuiltin3 = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function")();
  hexes2 = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
  asciis2 = { _0: 48, _9: 57, A: 65, F: 70, a: 97, f: 102 };
});

// node_modules/@noble/hashes/esm/_md.js
function setBigUint64(view, byteOffset, value, isLE) {
  if (typeof view.setBigUint64 === "function")
    return view.setBigUint64(byteOffset, value, isLE);
  const _32n = BigInt(32);
  const _u32_max = BigInt(4294967295);
  const wh = Number(value >> _32n & _u32_max);
  const wl = Number(value & _u32_max);
  const h = isLE ? 4 : 0;
  const l = isLE ? 0 : 4;
  view.setUint32(byteOffset + h, wh, isLE);
  view.setUint32(byteOffset + l, wl, isLE);
}
function Chi2(a, b, c) {
  return a & b ^ ~a & c;
}
function Maj2(a, b, c) {
  return a & b ^ a & c ^ b & c;
}
var HashMD2, SHA256_IV2;
var init__md2 = __esm(() => {
  init_utils4();
  HashMD2 = class HashMD2 extends Hash {
    constructor(blockLen, outputLen, padOffset, isLE) {
      super();
      this.finished = false;
      this.length = 0;
      this.pos = 0;
      this.destroyed = false;
      this.blockLen = blockLen;
      this.outputLen = outputLen;
      this.padOffset = padOffset;
      this.isLE = isLE;
      this.buffer = new Uint8Array(blockLen);
      this.view = createView3(this.buffer);
    }
    update(data) {
      aexists3(this);
      data = toBytes(data);
      abytes4(data);
      const { view, buffer, blockLen } = this;
      const len = data.length;
      for (let pos = 0;pos < len; ) {
        const take = Math.min(blockLen - this.pos, len - pos);
        if (take === blockLen) {
          const dataView = createView3(data);
          for (;blockLen <= len - pos; pos += blockLen)
            this.process(dataView, pos);
          continue;
        }
        buffer.set(data.subarray(pos, pos + take), this.pos);
        this.pos += take;
        pos += take;
        if (this.pos === blockLen) {
          this.process(view, 0);
          this.pos = 0;
        }
      }
      this.length += data.length;
      this.roundClean();
      return this;
    }
    digestInto(out) {
      aexists3(this);
      aoutput3(out, this);
      this.finished = true;
      const { buffer, view, blockLen, isLE } = this;
      let { pos } = this;
      buffer[pos++] = 128;
      clean3(this.buffer.subarray(pos));
      if (this.padOffset > blockLen - pos) {
        this.process(view, 0);
        pos = 0;
      }
      for (let i = pos;i < blockLen; i++)
        buffer[i] = 0;
      setBigUint64(view, blockLen - 8, BigInt(this.length * 8), isLE);
      this.process(view, 0);
      const oview = createView3(out);
      const len = this.outputLen;
      if (len % 4)
        throw new Error("_sha2: outputLen should be aligned to 32bit");
      const outLen = len / 4;
      const state = this.get();
      if (outLen > state.length)
        throw new Error("_sha2: outputLen bigger than state");
      for (let i = 0;i < outLen; i++)
        oview.setUint32(4 * i, state[i], isLE);
    }
    digest() {
      const { buffer, outputLen } = this;
      this.digestInto(buffer);
      const res = buffer.slice(0, outputLen);
      this.destroy();
      return res;
    }
    _cloneInto(to) {
      to || (to = new this.constructor);
      to.set(...this.get());
      const { blockLen, buffer, length, finished, destroyed, pos } = this;
      to.destroyed = destroyed;
      to.finished = finished;
      to.length = length;
      to.pos = pos;
      if (length % blockLen)
        to.buffer.set(buffer);
      return to;
    }
    clone() {
      return this._cloneInto();
    }
  };
  SHA256_IV2 = /* @__PURE__ */ Uint32Array.from([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
  ]);
});

// node_modules/@noble/hashes/esm/sha2.js
var SHA256_K2, SHA256_W2, SHA256, sha2562;
var init_sha22 = __esm(() => {
  init__md2();
  init_utils4();
  SHA256_K2 = /* @__PURE__ */ Uint32Array.from([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  SHA256_W2 = /* @__PURE__ */ new Uint32Array(64);
  SHA256 = class SHA256 extends HashMD2 {
    constructor(outputLen = 32) {
      super(64, outputLen, 8, false);
      this.A = SHA256_IV2[0] | 0;
      this.B = SHA256_IV2[1] | 0;
      this.C = SHA256_IV2[2] | 0;
      this.D = SHA256_IV2[3] | 0;
      this.E = SHA256_IV2[4] | 0;
      this.F = SHA256_IV2[5] | 0;
      this.G = SHA256_IV2[6] | 0;
      this.H = SHA256_IV2[7] | 0;
    }
    get() {
      const { A, B, C, D, E, F, G, H } = this;
      return [A, B, C, D, E, F, G, H];
    }
    set(A, B, C, D, E, F, G, H) {
      this.A = A | 0;
      this.B = B | 0;
      this.C = C | 0;
      this.D = D | 0;
      this.E = E | 0;
      this.F = F | 0;
      this.G = G | 0;
      this.H = H | 0;
    }
    process(view, offset) {
      for (let i = 0;i < 16; i++, offset += 4)
        SHA256_W2[i] = view.getUint32(offset, false);
      for (let i = 16;i < 64; i++) {
        const W15 = SHA256_W2[i - 15];
        const W2 = SHA256_W2[i - 2];
        const s0 = rotr2(W15, 7) ^ rotr2(W15, 18) ^ W15 >>> 3;
        const s1 = rotr2(W2, 17) ^ rotr2(W2, 19) ^ W2 >>> 10;
        SHA256_W2[i] = s1 + SHA256_W2[i - 7] + s0 + SHA256_W2[i - 16] | 0;
      }
      let { A, B, C, D, E, F, G, H } = this;
      for (let i = 0;i < 64; i++) {
        const sigma1 = rotr2(E, 6) ^ rotr2(E, 11) ^ rotr2(E, 25);
        const T1 = H + sigma1 + Chi2(E, F, G) + SHA256_K2[i] + SHA256_W2[i] | 0;
        const sigma0 = rotr2(A, 2) ^ rotr2(A, 13) ^ rotr2(A, 22);
        const T2 = sigma0 + Maj2(A, B, C) | 0;
        H = G;
        G = F;
        F = E;
        E = D + T1 | 0;
        D = C;
        C = B;
        B = A;
        A = T1 + T2 | 0;
      }
      A = A + this.A | 0;
      B = B + this.B | 0;
      C = C + this.C | 0;
      D = D + this.D | 0;
      E = E + this.E | 0;
      F = F + this.F | 0;
      G = G + this.G | 0;
      H = H + this.H | 0;
      this.set(A, B, C, D, E, F, G, H);
    }
    roundClean() {
      clean3(SHA256_W2);
    }
    destroy() {
      this.set(0, 0, 0, 0, 0, 0, 0, 0);
      clean3(this.buffer);
    }
  };
  sha2562 = /* @__PURE__ */ createHasher2(() => new SHA256);
});

// node_modules/@noble/hashes/esm/sha256.js
var sha2563;
var init_sha256 = __esm(() => {
  init_sha22();
  sha2563 = sha2562;
});

// src/mcp/capability-client.ts
import { createHash, randomUUID } from "crypto";
function capabilityClientContextFromEnv(env = process.env) {
  const wingmanUrl = env.WINGMAN_BROKER_URL?.trim() || env.WINGMAN_URL?.trim() || "";
  const sessionId = env.SESSION_ID?.trim() ?? "";
  const capabilityToken = env.WINGMAN_CAPABILITY?.trim() ?? "";
  if (!wingmanUrl || !sessionId || !capabilityToken) {
    throw new Error("Wingman capability context is unavailable; request a scoped session capability instead of a private key");
  }
  return { wingmanUrl: wingmanUrl.replace(/\/$/, ""), sessionId, capabilityToken };
}
async function callCapabilityBrokerResponse(path, body, context = capabilityClientContextFromEnv()) {
  const contextWingmanUrl = context.wingmanUrl.replace(/\/$/, "");
  const sameCapabilityContext = cachedCapabilitySessionId === context.sessionId && cachedCapabilityWingmanUrl === contextWingmanUrl;
  if (!sameCapabilityContext) {
    cachedCapabilityToken = context.capabilityToken;
    cachedCapabilitySeedToken = context.capabilityToken;
    cachedCapabilityStartedAt = Date.now();
    cachedCapabilitySessionId = context.sessionId;
    cachedCapabilityWingmanUrl = contextWingmanUrl;
  } else if (!cachedCapabilityToken) {
    cachedCapabilityToken = context.capabilityToken;
    cachedCapabilitySeedToken = context.capabilityToken;
  }
  if (sameCapabilityContext && (context.capabilityToken === cachedCapabilitySeedToken || context.capabilityToken === process.env.WINGMAN_CAPABILITY) && cachedCapabilityToken !== context.capabilityToken) {
    context = { ...context, capabilityToken: cachedCapabilityToken };
  }
  if (Date.now() - cachedCapabilityStartedAt >= REFRESH_AFTER_MS) {
    context = await refreshCapability(context);
  }
  let response = await requestCapability(path, body, context);
  if (response.status === 409 && await isReissuedCapabilityResponse(response)) {
    context = await adoptReissuedCapability(context);
    response = await requestCapability(path, body, context);
  }
  if (response.status === 403 && await isExpiredCapabilityResponse(response)) {
    context = await refreshCapability(context);
    response = await requestCapability(path, body, context);
  }
  return response;
}
async function callCapabilityBroker(path, body, context = capabilityClientContextFromEnv()) {
  const response = await callCapabilityBrokerResponse(path, body, context);
  if (!response.ok)
    throw await capabilityFailure(response, "request");
  return await response.json();
}
async function capabilityFailure(response, operation) {
  const error = await response.json().catch(() => ({}));
  if (response.status === 429 && error.code === "capability_rate_limited") {
    const retry = response.headers.get("retry-after");
    const seconds = retry === null ? NaN : Number(retry);
    const retryAfterMs = Number.isFinite(error.rateLimit?.retryAfterMs) ? Math.max(0, Number(error.rateLimit?.retryAfterMs)) : Number.isFinite(seconds) ? Math.max(0, seconds * 1000) : 60000;
    return new CapabilityRateLimitError(error.error ?? "Capability broker rate limit exceeded", retryAfterMs, error);
  }
  return Object.assign(new Error(error.error ?? `Capability broker ${operation} failed (${response.status})`), { status: response.status, envelope: error });
}
async function isReissuedCapabilityResponse(response) {
  const payload = await response.clone().json().catch(() => ({}));
  return payload.code === "capability_reissued";
}
function requestCapability(path, body, context) {
  const fetchImpl = context.fetch ?? globalThis.fetch;
  return fetchImpl(`${context.wingmanUrl}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${context.capabilityToken}`,
      "content-type": "application/json",
      "x-wingman-capability-nonce": randomUUID()
    },
    body: JSON.stringify({ ...body, sessionId: context.sessionId })
  });
}
async function isExpiredCapabilityResponse(response) {
  const payload = await response.clone().json().catch(() => ({}));
  return payload.error === "Capability has expired";
}
async function refreshCapability(context) {
  const fetchImpl = context.fetch ?? globalThis.fetch;
  const response = await fetchImpl(`${context.wingmanUrl}/api/mcp/capabilities/refresh`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${context.capabilityToken}`,
      "content-type": "application/json",
      "x-wingman-capability-nonce": randomUUID()
    },
    body: JSON.stringify({ sessionId: context.sessionId })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error ?? `Capability refresh failed (${response.status})`);
  }
  const result = await response.json();
  cachedCapabilityToken = result.token;
  cachedCapabilityStartedAt = Date.now();
  cachedCapabilitySessionId = context.sessionId;
  cachedCapabilityWingmanUrl = context.wingmanUrl.replace(/\/$/, "");
  process.env.WINGMAN_CAPABILITY = result.token;
  return { ...context, capabilityToken: result.token };
}
async function adoptReissuedCapability(context) {
  const fetchImpl = context.fetch ?? globalThis.fetch;
  const response = await fetchImpl(`${context.wingmanUrl}/api/mcp/capabilities/reissue-adopt`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${context.capabilityToken}`,
      "content-type": "application/json",
      "x-wingman-capability-nonce": randomUUID()
    },
    body: JSON.stringify({ sessionId: context.sessionId })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error ?? `Capability reissue adoption failed (${response.status})`);
  }
  const result = await response.json();
  cachedCapabilityToken = result.token;
  cachedCapabilityStartedAt = Date.now();
  cachedCapabilitySessionId = context.sessionId;
  cachedCapabilityWingmanUrl = context.wingmanUrl.replace(/\/$/, "");
  process.env.WINGMAN_CAPABILITY = result.token;
  return { ...context, capabilityToken: result.token };
}
async function readCapabilityIdentity(context = capabilityClientContextFromEnv()) {
  const fetchImpl = context.fetch ?? globalThis.fetch;
  const url = `${context.wingmanUrl}/api/mcp/capabilities/identity?sessionId=${encodeURIComponent(context.sessionId)}`;
  const response = await fetchImpl(url, {
    headers: {
      authorization: `Bearer ${context.capabilityToken}`,
      "x-wingman-capability-nonce": randomUUID()
    }
  });
  if (!response.ok)
    throw await capabilityFailure(response, "identity request");
  return await response.json();
}
var REFRESH_AFTER_MS, REFRESH_INTERVAL_MS, cachedCapabilityToken = "", cachedCapabilitySeedToken = "", cachedCapabilityStartedAt, cachedCapabilitySessionId = "", cachedCapabilityWingmanUrl = "", CapabilityRateLimitError;
var init_capability_client = __esm(() => {
  REFRESH_AFTER_MS = 90 * 60000;
  REFRESH_INTERVAL_MS = 90 * 60000;
  cachedCapabilityStartedAt = Date.now();
  CapabilityRateLimitError = class CapabilityRateLimitError extends Error {
    retryAfterMs;
    metadata;
    constructor(message, retryAfterMs, metadata) {
      super(message);
      this.name = "CapabilityRateLimitError";
      this.retryAfterMs = retryAfterMs;
      this.metadata = metadata;
    }
  };
});

// clis/lib/auth.ts
function resolveSecretKey(keyInput) {
  const raw = (keyInput ?? Bun.env.WINGMAN_NSEC ?? "").trim();
  if (!raw) {
    throw new Error("Missing operator signing key. Agent sessions must use --bot-crypto (capability broker); operators may provide --key or WINGMAN_NSEC.");
  }
  if (raw.startsWith("nsec1")) {
    const decoded = nip19_exports.decode(raw);
    if (decoded.type !== "nsec" || !(decoded.data instanceof Uint8Array)) {
      throw new Error("Invalid nsec key");
    }
    return decoded.data;
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return hexToBytes2(raw);
  }
  throw new Error("Signing key must be nsec or 64-char hex");
}
async function buildBotCryptoAuthHeader(brokerUrl, url, method, body) {
  let bodyHash;
  if (body !== undefined && body !== null) {
    const bodyBytes = new TextEncoder().encode(JSON.stringify(body));
    bodyHash = bytesToHex3(sha2563(bodyBytes));
  }
  const sessionId = Bun.env.SESSION_ID;
  if (!sessionId) {
    throw new Error("--bot-crypto requires SESSION_ID from an agent session");
  }
  const result = await callCapabilityBroker("/api/mcp/capabilities/nip98", { url, method, bodyHash }, { wingmanUrl: brokerUrl, sessionId, capabilityToken: Bun.env.WINGMAN_CAPABILITY ?? "" });
  return result.token;
}
async function requestJsonBotCrypto(baseUrl, method, path, body, brokerUrl = resolveCapabilityBrokerUrl(baseUrl), signingBaseUrl = baseUrl) {
  const url = new URL(path, baseUrl).toString();
  const signingUrl = new URL(path, signingBaseUrl).toString();
  const authorization = await buildBotCryptoAuthHeader(brokerUrl, signingUrl, method, body);
  const response = await fetch(url, {
    method,
    headers: {
      authorization,
      ...body !== undefined ? { "content-type": "application/json" } : {}
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const rawText = await response.text();
  let payload = {};
  if (rawText.length > 0) {
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = { error: rawText };
    }
  }
  if (!response.ok) {
    const message = typeof payload?.error === "string" ? payload.error : response.statusText || "Request failed";
    const detail = typeof payload?.message === "string" ? `: ${payload.message}` : "";
    throw new Error(`${response.status} ${message}${detail}`);
  }
  return payload;
}
function resolveCapabilityBrokerUrl(targetBaseUrl) {
  return resolveBaseUrl(Bun.env.WINGMAN_BROKER_URL ?? Bun.env.WINGMAN_URL ?? targetBaseUrl);
}
function resolveBaseUrl(urlInput) {
  let url;
  if (urlInput) {
    url = urlInput.replace(/\/$/, "");
  } else if (Bun.env.WINGMAN_URL) {
    url = Bun.env.WINGMAN_URL.replace(/\/$/, "");
  } else {
    const port = Number.parseInt(Bun.env.PORT ?? "3600", 10);
    const effectivePort = Number.isFinite(port) && port > 0 ? port : 3600;
    url = `http://127.0.0.1:${effectivePort}`;
  }
  const parsed = URL.parse(url);
  if (!parsed || parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("base_url must use http or https scheme");
  }
  return url;
}
var init_auth = __esm(() => {
  init_esm();
  init_sha256();
  init_utils4();
  init_capability_client();
});

// src/ambulando/cli.ts
async function runFreshAppCli(args, flag, textFile, call, context) {
  const [area, verb, id] = args;
  const command = `${area === "tasks" ? "task" : area ?? ""} ${verb ?? ""}`.trim();
  const required = (name) => {
    const value = flag(name);
    if (!value)
      throw new Error(`Missing ${name}`);
    return value;
  };
  if (area === "context")
    return context;
  for (const unsupported of ["--cursor", "--limit", "--scope"])
    if (flag(unsupported))
      throw new Error(`Fresh app option unsupported: ${unsupported}`);
  const invoke = call;
  call = (action, body) => invoke(action, {
    ...body,
    ...flag("--workspace") ? { workspaceId: flag("--workspace") } : {},
    ...flag("--channel") ? { channelId: flag("--channel") } : {},
    ...flag("--thread") ? { threadId: flag("--thread") } : {}
  });
  const taskId = id ?? flag("--task");
  const mentions = flag("--mentions-json") ? JSON.parse(required("--mentions-json")) : undefined;
  if (command === "thread read")
    return call("thread_read", {
      threadId: id ?? flag("--thread"),
      channelId: flag("--channel")
    });
  if (command === "chat reply")
    return call("chat_reply", {
      body: required("--body"),
      threadId: flag("--thread"),
      channelId: flag("--channel"),
      mentions
    });
  if (command === "task show")
    return call("task_get", { taskId });
  if (command === "task list")
    return call("task_list", {});
  if (command === "task create")
    return call("task_create", {
      title: required("--title"),
      description: flag("--description") ?? flag("--body"),
      state: flag("--state"),
      priority: flag("--priority")
    });
  if (command === "task comment")
    return call("task_comment", { taskId, body: required("--body"), mentions });
  if (command === "task comments")
    return call("task_comments", { taskId });
  if (command === "task state")
    return call("task_state", { taskId, state: required("--state") });
  if (command === "task assign")
    return call("task_assign", {
      taskId,
      ...flag("--unassign") ? { assigneeNpub: null } : flag("--npub") ? { assigneeNpub: flag("--npub") } : { assigneeActorId: required("--agent") }
    });
  if (command === "doc get" || command === "doc show")
    return call("doc_get", { documentId: id });
  if (command === "doc create")
    return call("doc_create", {
      title: required("--title"),
      body: textFile(required("--body-file"))
    });
  if (command === "doc update")
    return call("doc_update", {
      documentId: id,
      title: flag("--title"),
      body: textFile(required("--body-file")),
      captured_base: flag("--captured-base-json") ? JSON.parse(required("--captured-base-json")) : {
        row_version: required("--base-row-version"),
        base_body_sha256_hex: required("--base-body-sha256-hex"),
        base_version_id: flag("--base-version-id")
      }
    });
  if (command === "doc comments")
    return call("doc_comments", { documentId: id });
  if (command === "doc reply")
    return call("doc_reply", {
      documentId: id,
      commentId: flag("--comment"),
      body: required("--body"),
      mentions
    });
  if (command === "file get" || command === "file show")
    return call("file_get", { fileId: id, versionId: flag("--version") });
  if (command === "goal get" || command === "goal show")
    return call("goal_get", { fileId: id });
  throw new Error(`Fresh app command unsupported: ${command}`);
}

// node_modules/zod/v3/helpers/util.js
var util, objectUtil, ZodParsedType, getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return ZodParsedType.undefined;
    case "string":
      return ZodParsedType.string;
    case "number":
      return Number.isNaN(data) ? ZodParsedType.nan : ZodParsedType.number;
    case "boolean":
      return ZodParsedType.boolean;
    case "function":
      return ZodParsedType.function;
    case "bigint":
      return ZodParsedType.bigint;
    case "symbol":
      return ZodParsedType.symbol;
    case "object":
      if (Array.isArray(data)) {
        return ZodParsedType.array;
      }
      if (data === null) {
        return ZodParsedType.null;
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return ZodParsedType.promise;
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return ZodParsedType.map;
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return ZodParsedType.set;
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return ZodParsedType.date;
      }
      return ZodParsedType.object;
    default:
      return ZodParsedType.unknown;
  }
};
var init_util = __esm(() => {
  (function(util) {
    util.assertEqual = (_) => {};
    function assertIs(_arg) {}
    util.assertIs = assertIs;
    function assertNever(_x) {
      throw new Error;
    }
    util.assertNever = assertNever;
    util.arrayToEnum = (items) => {
      const obj = {};
      for (const item of items) {
        obj[item] = item;
      }
      return obj;
    };
    util.getValidEnumValues = (obj) => {
      const validKeys = util.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
      const filtered = {};
      for (const k of validKeys) {
        filtered[k] = obj[k];
      }
      return util.objectValues(filtered);
    };
    util.objectValues = (obj) => {
      return util.objectKeys(obj).map(function(e) {
        return obj[e];
      });
    };
    util.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object) => {
      const keys = [];
      for (const key in object) {
        if (Object.prototype.hasOwnProperty.call(object, key)) {
          keys.push(key);
        }
      }
      return keys;
    };
    util.find = (arr, checker) => {
      for (const item of arr) {
        if (checker(item))
          return item;
      }
      return;
    };
    util.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && Number.isFinite(val) && Math.floor(val) === val;
    function joinValues(array, separator = " | ") {
      return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
    }
    util.joinValues = joinValues;
    util.jsonStringifyReplacer = (_, value) => {
      if (typeof value === "bigint") {
        return value.toString();
      }
      return value;
    };
  })(util || (util = {}));
  (function(objectUtil) {
    objectUtil.mergeShapes = (first, second) => {
      return {
        ...first,
        ...second
      };
    };
  })(objectUtil || (objectUtil = {}));
  ZodParsedType = util.arrayToEnum([
    "string",
    "nan",
    "number",
    "integer",
    "float",
    "boolean",
    "date",
    "bigint",
    "symbol",
    "function",
    "undefined",
    "null",
    "array",
    "object",
    "unknown",
    "promise",
    "void",
    "never",
    "map",
    "set"
  ]);
});

// node_modules/zod/v3/ZodError.js
var ZodIssueCode, ZodError;
var init_ZodError = __esm(() => {
  init_util();
  ZodIssueCode = util.arrayToEnum([
    "invalid_type",
    "invalid_literal",
    "custom",
    "invalid_union",
    "invalid_union_discriminator",
    "invalid_enum_value",
    "unrecognized_keys",
    "invalid_arguments",
    "invalid_return_type",
    "invalid_date",
    "invalid_string",
    "too_small",
    "too_big",
    "invalid_intersection_types",
    "not_multiple_of",
    "not_finite"
  ]);
  ZodError = class ZodError extends Error {
    get errors() {
      return this.issues;
    }
    constructor(issues) {
      super();
      this.issues = [];
      this.addIssue = (sub) => {
        this.issues = [...this.issues, sub];
      };
      this.addIssues = (subs = []) => {
        this.issues = [...this.issues, ...subs];
      };
      const actualProto = new.target.prototype;
      if (Object.setPrototypeOf) {
        Object.setPrototypeOf(this, actualProto);
      } else {
        this.__proto__ = actualProto;
      }
      this.name = "ZodError";
      this.issues = issues;
    }
    format(_mapper) {
      const mapper = _mapper || function(issue) {
        return issue.message;
      };
      const fieldErrors = { _errors: [] };
      const processError = (error) => {
        for (const issue of error.issues) {
          if (issue.code === "invalid_union") {
            issue.unionErrors.map(processError);
          } else if (issue.code === "invalid_return_type") {
            processError(issue.returnTypeError);
          } else if (issue.code === "invalid_arguments") {
            processError(issue.argumentsError);
          } else if (issue.path.length === 0) {
            fieldErrors._errors.push(mapper(issue));
          } else {
            let curr = fieldErrors;
            let i = 0;
            while (i < issue.path.length) {
              const el = issue.path[i];
              const terminal = i === issue.path.length - 1;
              if (!terminal) {
                curr[el] = curr[el] || { _errors: [] };
              } else {
                curr[el] = curr[el] || { _errors: [] };
                curr[el]._errors.push(mapper(issue));
              }
              curr = curr[el];
              i++;
            }
          }
        }
      };
      processError(this);
      return fieldErrors;
    }
    static assert(value) {
      if (!(value instanceof ZodError)) {
        throw new Error(`Not a ZodError: ${value}`);
      }
    }
    toString() {
      return this.message;
    }
    get message() {
      return JSON.stringify(this.issues, util.jsonStringifyReplacer, 2);
    }
    get isEmpty() {
      return this.issues.length === 0;
    }
    flatten(mapper = (issue) => issue.message) {
      const fieldErrors = {};
      const formErrors = [];
      for (const sub of this.issues) {
        if (sub.path.length > 0) {
          const firstEl = sub.path[0];
          fieldErrors[firstEl] = fieldErrors[firstEl] || [];
          fieldErrors[firstEl].push(mapper(sub));
        } else {
          formErrors.push(mapper(sub));
        }
      }
      return { formErrors, fieldErrors };
    }
    get formErrors() {
      return this.flatten();
    }
  };
  ZodError.create = (issues) => {
    const error = new ZodError(issues);
    return error;
  };
});

// node_modules/zod/v3/locales/en.js
var errorMap = (issue, _ctx) => {
  let message;
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined) {
        message = "Required";
      } else {
        message = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode.invalid_literal:
      message = `Invalid literal value, expected ${JSON.stringify(issue.expected, util.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode.unrecognized_keys:
      message = `Unrecognized key(s) in object: ${util.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode.invalid_union:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_union_discriminator:
      message = `Invalid discriminator value. Expected ${util.joinValues(issue.options)}`;
      break;
    case ZodIssueCode.invalid_enum_value:
      message = `Invalid enum value. Expected ${util.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode.invalid_arguments:
      message = `Invalid function arguments`;
      break;
    case ZodIssueCode.invalid_return_type:
      message = `Invalid function return type`;
      break;
    case ZodIssueCode.invalid_date:
      message = `Invalid date`;
      break;
    case ZodIssueCode.invalid_string:
      if (typeof issue.validation === "object") {
        if ("includes" in issue.validation) {
          message = `Invalid input: must include "${issue.validation.includes}"`;
          if (typeof issue.validation.position === "number") {
            message = `${message} at one or more positions greater than or equal to ${issue.validation.position}`;
          }
        } else if ("startsWith" in issue.validation) {
          message = `Invalid input: must start with "${issue.validation.startsWith}"`;
        } else if ("endsWith" in issue.validation) {
          message = `Invalid input: must end with "${issue.validation.endsWith}"`;
        } else {
          util.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message = `Invalid ${issue.validation}`;
      } else {
        message = "Invalid";
      }
      break;
    case ZodIssueCode.too_small:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `more than`} ${issue.minimum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `over`} ${issue.minimum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "bigint")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue.minimum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.too_big:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `less than`} ${issue.maximum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `under`} ${issue.maximum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "bigint")
        message = `BigInt must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly` : issue.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue.maximum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.custom:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_intersection_types:
      message = `Intersection results could not be merged`;
      break;
    case ZodIssueCode.not_multiple_of:
      message = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode.not_finite:
      message = "Number must be finite";
      break;
    default:
      message = _ctx.defaultError;
      util.assertNever(issue);
  }
  return { message };
}, en_default;
var init_en = __esm(() => {
  init_ZodError();
  init_util();
  en_default = errorMap;
});

// node_modules/zod/v3/errors.js
function getErrorMap() {
  return overrideErrorMap;
}
var overrideErrorMap;
var init_errors = __esm(() => {
  init_en();
  overrideErrorMap = en_default;
});

// node_modules/zod/v3/helpers/parseUtil.js
function addIssueToContext(ctx, issueData) {
  const overrideMap = getErrorMap();
  const issue = makeIssue({
    issueData,
    data: ctx.data,
    path: ctx.path,
    errorMaps: [
      ctx.common.contextualErrorMap,
      ctx.schemaErrorMap,
      overrideMap,
      overrideMap === en_default ? undefined : en_default
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue);
}

class ParseStatus {
  constructor() {
    this.value = "valid";
  }
  dirty() {
    if (this.value === "valid")
      this.value = "dirty";
  }
  abort() {
    if (this.value !== "aborted")
      this.value = "aborted";
  }
  static mergeArray(status, results) {
    const arrayValue = [];
    for (const s of results) {
      if (s.status === "aborted")
        return INVALID;
      if (s.status === "dirty")
        status.dirty();
      arrayValue.push(s.value);
    }
    return { status: status.value, value: arrayValue };
  }
  static async mergeObjectAsync(status, pairs) {
    const syncPairs = [];
    for (const pair of pairs) {
      const key = await pair.key;
      const value = await pair.value;
      syncPairs.push({
        key,
        value
      });
    }
    return ParseStatus.mergeObjectSync(status, syncPairs);
  }
  static mergeObjectSync(status, pairs) {
    const finalObject = {};
    for (const pair of pairs) {
      const { key, value } = pair;
      if (key.status === "aborted")
        return INVALID;
      if (value.status === "aborted")
        return INVALID;
      if (key.status === "dirty")
        status.dirty();
      if (value.status === "dirty")
        status.dirty();
      if (key.value !== "__proto__" && (typeof value.value !== "undefined" || pair.alwaysSet)) {
        finalObject[key.value] = value.value;
      }
    }
    return { status: status.value, value: finalObject };
  }
}
var makeIssue = (params) => {
  const { data, path, errorMaps, issueData } = params;
  const fullPath = [...path, ...issueData.path || []];
  const fullIssue = {
    ...issueData,
    path: fullPath
  };
  if (issueData.message !== undefined) {
    return {
      ...issueData,
      path: fullPath,
      message: issueData.message
    };
  }
  let errorMessage = "";
  const maps = errorMaps.filter((m) => !!m).slice().reverse();
  for (const map of maps) {
    errorMessage = map(fullIssue, { data, defaultError: errorMessage }).message;
  }
  return {
    ...issueData,
    path: fullPath,
    message: errorMessage
  };
}, INVALID, DIRTY = (value) => ({ status: "dirty", value }), OK = (value) => ({ status: "valid", value }), isAborted = (x) => x.status === "aborted", isDirty = (x) => x.status === "dirty", isValid2 = (x) => x.status === "valid", isAsync = (x) => typeof Promise !== "undefined" && x instanceof Promise;
var init_parseUtil = __esm(() => {
  init_errors();
  init_en();
  INVALID = Object.freeze({
    status: "aborted"
  });
});

// node_modules/zod/v3/helpers/typeAliases.js
var init_typeAliases = () => {};

// node_modules/zod/v3/helpers/errorUtil.js
var errorUtil;
var init_errorUtil = __esm(() => {
  (function(errorUtil) {
    errorUtil.errToObj = (message) => typeof message === "string" ? { message } : message || {};
    errorUtil.toString = (message) => typeof message === "string" ? message : message?.message;
  })(errorUtil || (errorUtil = {}));
});

// node_modules/zod/v3/types.js
class ParseInputLazyPath {
  constructor(parent, value, path, key) {
    this._cachedPath = [];
    this.parent = parent;
    this.data = value;
    this._path = path;
    this._key = key;
  }
  get path() {
    if (!this._cachedPath.length) {
      if (Array.isArray(this._key)) {
        this._cachedPath.push(...this._path, ...this._key);
      } else {
        this._cachedPath.push(...this._path, this._key);
      }
    }
    return this._cachedPath;
  }
}
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap, invalid_type_error, required_error, description } = params;
  if (errorMap && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap)
    return { errorMap, description };
  const customMap = (iss, ctx) => {
    const { message } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message ?? ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: message ?? required_error ?? ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: message ?? invalid_type_error ?? ctx.defaultError };
  };
  return { errorMap: customMap, description };
}

class ZodType {
  get description() {
    return this._def.description;
  }
  _getType(input) {
    return getParsedType(input.data);
  }
  _getOrReturnCtx(input, ctx) {
    return ctx || {
      common: input.parent.common,
      data: input.data,
      parsedType: getParsedType(input.data),
      schemaErrorMap: this._def.errorMap,
      path: input.path,
      parent: input.parent
    };
  }
  _processInputParams(input) {
    return {
      status: new ParseStatus,
      ctx: {
        common: input.parent.common,
        data: input.data,
        parsedType: getParsedType(input.data),
        schemaErrorMap: this._def.errorMap,
        path: input.path,
        parent: input.parent
      }
    };
  }
  _parseSync(input) {
    const result = this._parse(input);
    if (isAsync(result)) {
      throw new Error("Synchronous parse encountered promise.");
    }
    return result;
  }
  _parseAsync(input) {
    const result = this._parse(input);
    return Promise.resolve(result);
  }
  parse(data, params) {
    const result = this.safeParse(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  safeParse(data, params) {
    const ctx = {
      common: {
        issues: [],
        async: params?.async ?? false,
        contextualErrorMap: params?.errorMap
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const result = this._parseSync({ data, path: ctx.path, parent: ctx });
    return handleResult(ctx, result);
  }
  "~validate"(data) {
    const ctx = {
      common: {
        issues: [],
        async: !!this["~standard"].async
      },
      path: [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    if (!this["~standard"].async) {
      try {
        const result = this._parseSync({ data, path: [], parent: ctx });
        return isValid2(result) ? {
          value: result.value
        } : {
          issues: ctx.common.issues
        };
      } catch (err) {
        if (err?.message?.toLowerCase()?.includes("encountered")) {
          this["~standard"].async = true;
        }
        ctx.common = {
          issues: [],
          async: true
        };
      }
    }
    return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid2(result) ? {
      value: result.value
    } : {
      issues: ctx.common.issues
    });
  }
  async parseAsync(data, params) {
    const result = await this.safeParseAsync(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  async safeParseAsync(data, params) {
    const ctx = {
      common: {
        issues: [],
        contextualErrorMap: params?.errorMap,
        async: true
      },
      path: params?.path || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
    const result = await (isAsync(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
    return handleResult(ctx, result);
  }
  refine(check, message) {
    const getIssueProperties = (val) => {
      if (typeof message === "string" || typeof message === "undefined") {
        return { message };
      } else if (typeof message === "function") {
        return message(val);
      } else {
        return message;
      }
    };
    return this._refinement((val, ctx) => {
      const result = check(val);
      const setError = () => ctx.addIssue({
        code: ZodIssueCode.custom,
        ...getIssueProperties(val)
      });
      if (typeof Promise !== "undefined" && result instanceof Promise) {
        return result.then((data) => {
          if (!data) {
            setError();
            return false;
          } else {
            return true;
          }
        });
      }
      if (!result) {
        setError();
        return false;
      } else {
        return true;
      }
    });
  }
  refinement(check, refinementData) {
    return this._refinement((val, ctx) => {
      if (!check(val)) {
        ctx.addIssue(typeof refinementData === "function" ? refinementData(val, ctx) : refinementData);
        return false;
      } else {
        return true;
      }
    });
  }
  _refinement(refinement) {
    return new ZodEffects({
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "refinement", refinement }
    });
  }
  superRefine(refinement) {
    return this._refinement(refinement);
  }
  constructor(def) {
    this.spa = this.safeParseAsync;
    this._def = def;
    this.parse = this.parse.bind(this);
    this.safeParse = this.safeParse.bind(this);
    this.parseAsync = this.parseAsync.bind(this);
    this.safeParseAsync = this.safeParseAsync.bind(this);
    this.spa = this.spa.bind(this);
    this.refine = this.refine.bind(this);
    this.refinement = this.refinement.bind(this);
    this.superRefine = this.superRefine.bind(this);
    this.optional = this.optional.bind(this);
    this.nullable = this.nullable.bind(this);
    this.nullish = this.nullish.bind(this);
    this.array = this.array.bind(this);
    this.promise = this.promise.bind(this);
    this.or = this.or.bind(this);
    this.and = this.and.bind(this);
    this.transform = this.transform.bind(this);
    this.brand = this.brand.bind(this);
    this.default = this.default.bind(this);
    this.catch = this.catch.bind(this);
    this.describe = this.describe.bind(this);
    this.pipe = this.pipe.bind(this);
    this.readonly = this.readonly.bind(this);
    this.isNullable = this.isNullable.bind(this);
    this.isOptional = this.isOptional.bind(this);
    this["~standard"] = {
      version: 1,
      vendor: "zod",
      validate: (data) => this["~validate"](data)
    };
  }
  optional() {
    return ZodOptional.create(this, this._def);
  }
  nullable() {
    return ZodNullable.create(this, this._def);
  }
  nullish() {
    return this.nullable().optional();
  }
  array() {
    return ZodArray.create(this);
  }
  promise() {
    return ZodPromise.create(this, this._def);
  }
  or(option) {
    return ZodUnion.create([this, option], this._def);
  }
  and(incoming) {
    return ZodIntersection.create(this, incoming, this._def);
  }
  transform(transform) {
    return new ZodEffects({
      ...processCreateParams(this._def),
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "transform", transform }
    });
  }
  default(def) {
    const defaultValueFunc = typeof def === "function" ? def : () => def;
    return new ZodDefault({
      ...processCreateParams(this._def),
      innerType: this,
      defaultValue: defaultValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodDefault
    });
  }
  brand() {
    return new ZodBranded({
      typeName: ZodFirstPartyTypeKind.ZodBranded,
      type: this,
      ...processCreateParams(this._def)
    });
  }
  catch(def) {
    const catchValueFunc = typeof def === "function" ? def : () => def;
    return new ZodCatch({
      ...processCreateParams(this._def),
      innerType: this,
      catchValue: catchValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodCatch
    });
  }
  describe(description) {
    const This = this.constructor;
    return new This({
      ...this._def,
      description
    });
  }
  pipe(target) {
    return ZodPipeline.create(this, target);
  }
  readonly() {
    return ZodReadonly.create(this);
  }
  isOptional() {
    return this.safeParse(undefined).success;
  }
  isNullable() {
    return this.safeParse(null).success;
  }
}
function timeRegexSource(args) {
  let secondsRegexSource = `[0-5]\\d`;
  if (args.precision) {
    secondsRegexSource = `${secondsRegexSource}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    secondsRegexSource = `${secondsRegexSource}(\\.\\d+)?`;
  }
  const secondsQuantifier = args.precision ? "+" : "?";
  return `([01]\\d|2[0-3]):[0-5]\\d(:${secondsRegexSource})${secondsQuantifier}`;
}
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
function isValidJWT(jwt, alg) {
  if (!jwtRegex.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    if (!header)
      return false;
    const base64 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base64));
    if (typeof decoded !== "object" || decoded === null)
      return false;
    if ("typ" in decoded && decoded?.typ !== "JWT")
      return false;
    if (!decoded.alg)
      return false;
    if (alg && decoded.alg !== alg)
      return false;
    return true;
  } catch {
    return false;
  }
}
function isValidCidr(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = Number.parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = Number.parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / 10 ** decCount;
}
function deepPartialify(schema) {
  if (schema instanceof ZodObject) {
    const newShape = {};
    for (const key in schema.shape) {
      const fieldSchema = schema.shape[key];
      newShape[key] = ZodOptional.create(deepPartialify(fieldSchema));
    }
    return new ZodObject({
      ...schema._def,
      shape: () => newShape
    });
  } else if (schema instanceof ZodArray) {
    return new ZodArray({
      ...schema._def,
      type: deepPartialify(schema.element)
    });
  } else if (schema instanceof ZodOptional) {
    return ZodOptional.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodNullable) {
    return ZodNullable.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodTuple) {
    return ZodTuple.create(schema.items.map((item) => deepPartialify(item)));
  } else {
    return schema;
  }
}
function mergeValues(a, b) {
  const aType = getParsedType(a);
  const bType = getParsedType(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b);
    const sharedKeys = util.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0;index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
function createZodEnum(values, params) {
  return new ZodEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
var handleResult = (ctx, result) => {
  if (isValid2(result)) {
    return { success: true, data: result.value };
  } else {
    if (!ctx.common.issues.length) {
      throw new Error("Validation failed but no issues detected.");
    }
    return {
      success: false,
      get error() {
        if (this._error)
          return this._error;
        const error = new ZodError(ctx.common.issues);
        this._error = error;
        return this._error;
      }
    };
  }
}, cuidRegex, cuid2Regex, ulidRegex, uuidRegex, nanoidRegex, jwtRegex, durationRegex, emailRegex, _emojiRegex = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`, emojiRegex, ipv4Regex, ipv4CidrRegex, ipv6Regex, ipv6CidrRegex, base64Regex, base64urlRegex, dateRegexSource = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`, dateRegex, ZodString, ZodNumber, ZodBigInt, ZodBoolean, ZodDate, ZodSymbol, ZodUndefined, ZodNull, ZodAny, ZodUnknown, ZodNever, ZodVoid, ZodArray, ZodObject, ZodUnion, getDiscriminator = (type) => {
  if (type instanceof ZodLazy) {
    return getDiscriminator(type.schema);
  } else if (type instanceof ZodEffects) {
    return getDiscriminator(type.innerType());
  } else if (type instanceof ZodLiteral) {
    return [type.value];
  } else if (type instanceof ZodEnum) {
    return type.options;
  } else if (type instanceof ZodNativeEnum) {
    return util.objectValues(type.enum);
  } else if (type instanceof ZodDefault) {
    return getDiscriminator(type._def.innerType);
  } else if (type instanceof ZodUndefined) {
    return [undefined];
  } else if (type instanceof ZodNull) {
    return [null];
  } else if (type instanceof ZodOptional) {
    return [undefined, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodNullable) {
    return [null, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodBranded) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodReadonly) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodCatch) {
    return getDiscriminator(type._def.innerType);
  } else {
    return [];
  }
}, ZodDiscriminatedUnion, ZodIntersection, ZodTuple, ZodRecord, ZodMap, ZodSet, ZodFunction, ZodLazy, ZodLiteral, ZodEnum, ZodNativeEnum, ZodPromise, ZodEffects, ZodOptional, ZodNullable, ZodDefault, ZodCatch, ZodNaN, BRAND, ZodBranded, ZodPipeline, ZodReadonly, late, ZodFirstPartyTypeKind, stringType, numberType, nanType, bigIntType, booleanType, dateType, symbolType, undefinedType, nullType, anyType, unknownType, neverType, voidType, arrayType, objectType, strictObjectType, unionType, discriminatedUnionType, intersectionType, tupleType, recordType, mapType, setType, functionType, lazyType, literalType, enumType, nativeEnumType, promiseType, effectsType, optionalType, nullableType, preprocessType, pipelineType;
var init_types = __esm(() => {
  init_ZodError();
  init_errors();
  init_errorUtil();
  init_parseUtil();
  init_util();
  cuidRegex = /^c[^\s-]{8,}$/i;
  cuid2Regex = /^[0-9a-z]+$/;
  ulidRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
  uuidRegex = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
  nanoidRegex = /^[a-z0-9_-]{21}$/i;
  jwtRegex = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
  durationRegex = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
  emailRegex = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
  ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
  ipv4CidrRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
  ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
  ipv6CidrRegex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
  base64Regex = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
  base64urlRegex = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
  dateRegex = new RegExp(`^${dateRegexSource}$`);
  ZodString = class ZodString extends ZodType {
    _parse(input) {
      if (this._def.coerce) {
        input.data = String(input.data);
      }
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.string) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.string,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const status = new ParseStatus;
      let ctx = undefined;
      for (const check of this._def.checks) {
        if (check.kind === "min") {
          if (input.data.length < check.value) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: check.value,
              type: "string",
              inclusive: true,
              exact: false,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "max") {
          if (input.data.length > check.value) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: check.value,
              type: "string",
              inclusive: true,
              exact: false,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "length") {
          const tooBig = input.data.length > check.value;
          const tooSmall = input.data.length < check.value;
          if (tooBig || tooSmall) {
            ctx = this._getOrReturnCtx(input, ctx);
            if (tooBig) {
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_big,
                maximum: check.value,
                type: "string",
                inclusive: true,
                exact: true,
                message: check.message
              });
            } else if (tooSmall) {
              addIssueToContext(ctx, {
                code: ZodIssueCode.too_small,
                minimum: check.value,
                type: "string",
                inclusive: true,
                exact: true,
                message: check.message
              });
            }
            status.dirty();
          }
        } else if (check.kind === "email") {
          if (!emailRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "email",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "emoji") {
          if (!emojiRegex) {
            emojiRegex = new RegExp(_emojiRegex, "u");
          }
          if (!emojiRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "emoji",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "uuid") {
          if (!uuidRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "uuid",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "nanoid") {
          if (!nanoidRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "nanoid",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "cuid") {
          if (!cuidRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "cuid",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "cuid2") {
          if (!cuid2Regex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "cuid2",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "ulid") {
          if (!ulidRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "ulid",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "url") {
          try {
            new URL(input.data);
          } catch {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "url",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "regex") {
          check.regex.lastIndex = 0;
          const testResult = check.regex.test(input.data);
          if (!testResult) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "regex",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "trim") {
          input.data = input.data.trim();
        } else if (check.kind === "includes") {
          if (!input.data.includes(check.value, check.position)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_string,
              validation: { includes: check.value, position: check.position },
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "toLowerCase") {
          input.data = input.data.toLowerCase();
        } else if (check.kind === "toUpperCase") {
          input.data = input.data.toUpperCase();
        } else if (check.kind === "startsWith") {
          if (!input.data.startsWith(check.value)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_string,
              validation: { startsWith: check.value },
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "endsWith") {
          if (!input.data.endsWith(check.value)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_string,
              validation: { endsWith: check.value },
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "datetime") {
          const regex = datetimeRegex(check);
          if (!regex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_string,
              validation: "datetime",
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "date") {
          const regex = dateRegex;
          if (!regex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_string,
              validation: "date",
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "time") {
          const regex = timeRegex(check);
          if (!regex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_string,
              validation: "time",
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "duration") {
          if (!durationRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "duration",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "ip") {
          if (!isValidIP(input.data, check.version)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "ip",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "jwt") {
          if (!isValidJWT(input.data, check.alg)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "jwt",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "cidr") {
          if (!isValidCidr(input.data, check.version)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "cidr",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "base64") {
          if (!base64Regex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "base64",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "base64url") {
          if (!base64urlRegex.test(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              validation: "base64url",
              code: ZodIssueCode.invalid_string,
              message: check.message
            });
            status.dirty();
          }
        } else {
          util.assertNever(check);
        }
      }
      return { status: status.value, value: input.data };
    }
    _regex(regex, validation, message) {
      return this.refinement((data) => regex.test(data), {
        validation,
        code: ZodIssueCode.invalid_string,
        ...errorUtil.errToObj(message)
      });
    }
    _addCheck(check) {
      return new ZodString({
        ...this._def,
        checks: [...this._def.checks, check]
      });
    }
    email(message) {
      return this._addCheck({ kind: "email", ...errorUtil.errToObj(message) });
    }
    url(message) {
      return this._addCheck({ kind: "url", ...errorUtil.errToObj(message) });
    }
    emoji(message) {
      return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message) });
    }
    uuid(message) {
      return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message) });
    }
    nanoid(message) {
      return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message) });
    }
    cuid(message) {
      return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message) });
    }
    cuid2(message) {
      return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message) });
    }
    ulid(message) {
      return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message) });
    }
    base64(message) {
      return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message) });
    }
    base64url(message) {
      return this._addCheck({
        kind: "base64url",
        ...errorUtil.errToObj(message)
      });
    }
    jwt(options) {
      return this._addCheck({ kind: "jwt", ...errorUtil.errToObj(options) });
    }
    ip(options) {
      return this._addCheck({ kind: "ip", ...errorUtil.errToObj(options) });
    }
    cidr(options) {
      return this._addCheck({ kind: "cidr", ...errorUtil.errToObj(options) });
    }
    datetime(options) {
      if (typeof options === "string") {
        return this._addCheck({
          kind: "datetime",
          precision: null,
          offset: false,
          local: false,
          message: options
        });
      }
      return this._addCheck({
        kind: "datetime",
        precision: typeof options?.precision === "undefined" ? null : options?.precision,
        offset: options?.offset ?? false,
        local: options?.local ?? false,
        ...errorUtil.errToObj(options?.message)
      });
    }
    date(message) {
      return this._addCheck({ kind: "date", message });
    }
    time(options) {
      if (typeof options === "string") {
        return this._addCheck({
          kind: "time",
          precision: null,
          message: options
        });
      }
      return this._addCheck({
        kind: "time",
        precision: typeof options?.precision === "undefined" ? null : options?.precision,
        ...errorUtil.errToObj(options?.message)
      });
    }
    duration(message) {
      return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message) });
    }
    regex(regex, message) {
      return this._addCheck({
        kind: "regex",
        regex,
        ...errorUtil.errToObj(message)
      });
    }
    includes(value, options) {
      return this._addCheck({
        kind: "includes",
        value,
        position: options?.position,
        ...errorUtil.errToObj(options?.message)
      });
    }
    startsWith(value, message) {
      return this._addCheck({
        kind: "startsWith",
        value,
        ...errorUtil.errToObj(message)
      });
    }
    endsWith(value, message) {
      return this._addCheck({
        kind: "endsWith",
        value,
        ...errorUtil.errToObj(message)
      });
    }
    min(minLength, message) {
      return this._addCheck({
        kind: "min",
        value: minLength,
        ...errorUtil.errToObj(message)
      });
    }
    max(maxLength, message) {
      return this._addCheck({
        kind: "max",
        value: maxLength,
        ...errorUtil.errToObj(message)
      });
    }
    length(len, message) {
      return this._addCheck({
        kind: "length",
        value: len,
        ...errorUtil.errToObj(message)
      });
    }
    nonempty(message) {
      return this.min(1, errorUtil.errToObj(message));
    }
    trim() {
      return new ZodString({
        ...this._def,
        checks: [...this._def.checks, { kind: "trim" }]
      });
    }
    toLowerCase() {
      return new ZodString({
        ...this._def,
        checks: [...this._def.checks, { kind: "toLowerCase" }]
      });
    }
    toUpperCase() {
      return new ZodString({
        ...this._def,
        checks: [...this._def.checks, { kind: "toUpperCase" }]
      });
    }
    get isDatetime() {
      return !!this._def.checks.find((ch) => ch.kind === "datetime");
    }
    get isDate() {
      return !!this._def.checks.find((ch) => ch.kind === "date");
    }
    get isTime() {
      return !!this._def.checks.find((ch) => ch.kind === "time");
    }
    get isDuration() {
      return !!this._def.checks.find((ch) => ch.kind === "duration");
    }
    get isEmail() {
      return !!this._def.checks.find((ch) => ch.kind === "email");
    }
    get isURL() {
      return !!this._def.checks.find((ch) => ch.kind === "url");
    }
    get isEmoji() {
      return !!this._def.checks.find((ch) => ch.kind === "emoji");
    }
    get isUUID() {
      return !!this._def.checks.find((ch) => ch.kind === "uuid");
    }
    get isNANOID() {
      return !!this._def.checks.find((ch) => ch.kind === "nanoid");
    }
    get isCUID() {
      return !!this._def.checks.find((ch) => ch.kind === "cuid");
    }
    get isCUID2() {
      return !!this._def.checks.find((ch) => ch.kind === "cuid2");
    }
    get isULID() {
      return !!this._def.checks.find((ch) => ch.kind === "ulid");
    }
    get isIP() {
      return !!this._def.checks.find((ch) => ch.kind === "ip");
    }
    get isCIDR() {
      return !!this._def.checks.find((ch) => ch.kind === "cidr");
    }
    get isBase64() {
      return !!this._def.checks.find((ch) => ch.kind === "base64");
    }
    get isBase64url() {
      return !!this._def.checks.find((ch) => ch.kind === "base64url");
    }
    get minLength() {
      let min = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "min") {
          if (min === null || ch.value > min)
            min = ch.value;
        }
      }
      return min;
    }
    get maxLength() {
      let max = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "max") {
          if (max === null || ch.value < max)
            max = ch.value;
        }
      }
      return max;
    }
  };
  ZodString.create = (params) => {
    return new ZodString({
      checks: [],
      typeName: ZodFirstPartyTypeKind.ZodString,
      coerce: params?.coerce ?? false,
      ...processCreateParams(params)
    });
  };
  ZodNumber = class ZodNumber extends ZodType {
    constructor() {
      super(...arguments);
      this.min = this.gte;
      this.max = this.lte;
      this.step = this.multipleOf;
    }
    _parse(input) {
      if (this._def.coerce) {
        input.data = Number(input.data);
      }
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.number) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.number,
          received: ctx.parsedType
        });
        return INVALID;
      }
      let ctx = undefined;
      const status = new ParseStatus;
      for (const check of this._def.checks) {
        if (check.kind === "int") {
          if (!util.isInteger(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.invalid_type,
              expected: "integer",
              received: "float",
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "min") {
          const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
          if (tooSmall) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: check.value,
              type: "number",
              inclusive: check.inclusive,
              exact: false,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "max") {
          const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
          if (tooBig) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: check.value,
              type: "number",
              inclusive: check.inclusive,
              exact: false,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "multipleOf") {
          if (floatSafeRemainder(input.data, check.value) !== 0) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.not_multiple_of,
              multipleOf: check.value,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "finite") {
          if (!Number.isFinite(input.data)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.not_finite,
              message: check.message
            });
            status.dirty();
          }
        } else {
          util.assertNever(check);
        }
      }
      return { status: status.value, value: input.data };
    }
    gte(value, message) {
      return this.setLimit("min", value, true, errorUtil.toString(message));
    }
    gt(value, message) {
      return this.setLimit("min", value, false, errorUtil.toString(message));
    }
    lte(value, message) {
      return this.setLimit("max", value, true, errorUtil.toString(message));
    }
    lt(value, message) {
      return this.setLimit("max", value, false, errorUtil.toString(message));
    }
    setLimit(kind, value, inclusive, message) {
      return new ZodNumber({
        ...this._def,
        checks: [
          ...this._def.checks,
          {
            kind,
            value,
            inclusive,
            message: errorUtil.toString(message)
          }
        ]
      });
    }
    _addCheck(check) {
      return new ZodNumber({
        ...this._def,
        checks: [...this._def.checks, check]
      });
    }
    int(message) {
      return this._addCheck({
        kind: "int",
        message: errorUtil.toString(message)
      });
    }
    positive(message) {
      return this._addCheck({
        kind: "min",
        value: 0,
        inclusive: false,
        message: errorUtil.toString(message)
      });
    }
    negative(message) {
      return this._addCheck({
        kind: "max",
        value: 0,
        inclusive: false,
        message: errorUtil.toString(message)
      });
    }
    nonpositive(message) {
      return this._addCheck({
        kind: "max",
        value: 0,
        inclusive: true,
        message: errorUtil.toString(message)
      });
    }
    nonnegative(message) {
      return this._addCheck({
        kind: "min",
        value: 0,
        inclusive: true,
        message: errorUtil.toString(message)
      });
    }
    multipleOf(value, message) {
      return this._addCheck({
        kind: "multipleOf",
        value,
        message: errorUtil.toString(message)
      });
    }
    finite(message) {
      return this._addCheck({
        kind: "finite",
        message: errorUtil.toString(message)
      });
    }
    safe(message) {
      return this._addCheck({
        kind: "min",
        inclusive: true,
        value: Number.MIN_SAFE_INTEGER,
        message: errorUtil.toString(message)
      })._addCheck({
        kind: "max",
        inclusive: true,
        value: Number.MAX_SAFE_INTEGER,
        message: errorUtil.toString(message)
      });
    }
    get minValue() {
      let min = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "min") {
          if (min === null || ch.value > min)
            min = ch.value;
        }
      }
      return min;
    }
    get maxValue() {
      let max = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "max") {
          if (max === null || ch.value < max)
            max = ch.value;
        }
      }
      return max;
    }
    get isInt() {
      return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util.isInteger(ch.value));
    }
    get isFinite() {
      let max = null;
      let min = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "finite" || ch.kind === "int" || ch.kind === "multipleOf") {
          return true;
        } else if (ch.kind === "min") {
          if (min === null || ch.value > min)
            min = ch.value;
        } else if (ch.kind === "max") {
          if (max === null || ch.value < max)
            max = ch.value;
        }
      }
      return Number.isFinite(min) && Number.isFinite(max);
    }
  };
  ZodNumber.create = (params) => {
    return new ZodNumber({
      checks: [],
      typeName: ZodFirstPartyTypeKind.ZodNumber,
      coerce: params?.coerce || false,
      ...processCreateParams(params)
    });
  };
  ZodBigInt = class ZodBigInt extends ZodType {
    constructor() {
      super(...arguments);
      this.min = this.gte;
      this.max = this.lte;
    }
    _parse(input) {
      if (this._def.coerce) {
        try {
          input.data = BigInt(input.data);
        } catch {
          return this._getInvalidInput(input);
        }
      }
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.bigint) {
        return this._getInvalidInput(input);
      }
      let ctx = undefined;
      const status = new ParseStatus;
      for (const check of this._def.checks) {
        if (check.kind === "min") {
          const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
          if (tooSmall) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              type: "bigint",
              minimum: check.value,
              inclusive: check.inclusive,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "max") {
          const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
          if (tooBig) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              type: "bigint",
              maximum: check.value,
              inclusive: check.inclusive,
              message: check.message
            });
            status.dirty();
          }
        } else if (check.kind === "multipleOf") {
          if (input.data % check.value !== BigInt(0)) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.not_multiple_of,
              multipleOf: check.value,
              message: check.message
            });
            status.dirty();
          }
        } else {
          util.assertNever(check);
        }
      }
      return { status: status.value, value: input.data };
    }
    _getInvalidInput(input) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.bigint,
        received: ctx.parsedType
      });
      return INVALID;
    }
    gte(value, message) {
      return this.setLimit("min", value, true, errorUtil.toString(message));
    }
    gt(value, message) {
      return this.setLimit("min", value, false, errorUtil.toString(message));
    }
    lte(value, message) {
      return this.setLimit("max", value, true, errorUtil.toString(message));
    }
    lt(value, message) {
      return this.setLimit("max", value, false, errorUtil.toString(message));
    }
    setLimit(kind, value, inclusive, message) {
      return new ZodBigInt({
        ...this._def,
        checks: [
          ...this._def.checks,
          {
            kind,
            value,
            inclusive,
            message: errorUtil.toString(message)
          }
        ]
      });
    }
    _addCheck(check) {
      return new ZodBigInt({
        ...this._def,
        checks: [...this._def.checks, check]
      });
    }
    positive(message) {
      return this._addCheck({
        kind: "min",
        value: BigInt(0),
        inclusive: false,
        message: errorUtil.toString(message)
      });
    }
    negative(message) {
      return this._addCheck({
        kind: "max",
        value: BigInt(0),
        inclusive: false,
        message: errorUtil.toString(message)
      });
    }
    nonpositive(message) {
      return this._addCheck({
        kind: "max",
        value: BigInt(0),
        inclusive: true,
        message: errorUtil.toString(message)
      });
    }
    nonnegative(message) {
      return this._addCheck({
        kind: "min",
        value: BigInt(0),
        inclusive: true,
        message: errorUtil.toString(message)
      });
    }
    multipleOf(value, message) {
      return this._addCheck({
        kind: "multipleOf",
        value,
        message: errorUtil.toString(message)
      });
    }
    get minValue() {
      let min = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "min") {
          if (min === null || ch.value > min)
            min = ch.value;
        }
      }
      return min;
    }
    get maxValue() {
      let max = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "max") {
          if (max === null || ch.value < max)
            max = ch.value;
        }
      }
      return max;
    }
  };
  ZodBigInt.create = (params) => {
    return new ZodBigInt({
      checks: [],
      typeName: ZodFirstPartyTypeKind.ZodBigInt,
      coerce: params?.coerce ?? false,
      ...processCreateParams(params)
    });
  };
  ZodBoolean = class ZodBoolean extends ZodType {
    _parse(input) {
      if (this._def.coerce) {
        input.data = Boolean(input.data);
      }
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.boolean) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.boolean,
          received: ctx.parsedType
        });
        return INVALID;
      }
      return OK(input.data);
    }
  };
  ZodBoolean.create = (params) => {
    return new ZodBoolean({
      typeName: ZodFirstPartyTypeKind.ZodBoolean,
      coerce: params?.coerce || false,
      ...processCreateParams(params)
    });
  };
  ZodDate = class ZodDate extends ZodType {
    _parse(input) {
      if (this._def.coerce) {
        input.data = new Date(input.data);
      }
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.date) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.date,
          received: ctx.parsedType
        });
        return INVALID;
      }
      if (Number.isNaN(input.data.getTime())) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_date
        });
        return INVALID;
      }
      const status = new ParseStatus;
      let ctx = undefined;
      for (const check of this._def.checks) {
        if (check.kind === "min") {
          if (input.data.getTime() < check.value) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              message: check.message,
              inclusive: true,
              exact: false,
              minimum: check.value,
              type: "date"
            });
            status.dirty();
          }
        } else if (check.kind === "max") {
          if (input.data.getTime() > check.value) {
            ctx = this._getOrReturnCtx(input, ctx);
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              message: check.message,
              inclusive: true,
              exact: false,
              maximum: check.value,
              type: "date"
            });
            status.dirty();
          }
        } else {
          util.assertNever(check);
        }
      }
      return {
        status: status.value,
        value: new Date(input.data.getTime())
      };
    }
    _addCheck(check) {
      return new ZodDate({
        ...this._def,
        checks: [...this._def.checks, check]
      });
    }
    min(minDate, message) {
      return this._addCheck({
        kind: "min",
        value: minDate.getTime(),
        message: errorUtil.toString(message)
      });
    }
    max(maxDate, message) {
      return this._addCheck({
        kind: "max",
        value: maxDate.getTime(),
        message: errorUtil.toString(message)
      });
    }
    get minDate() {
      let min = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "min") {
          if (min === null || ch.value > min)
            min = ch.value;
        }
      }
      return min != null ? new Date(min) : null;
    }
    get maxDate() {
      let max = null;
      for (const ch of this._def.checks) {
        if (ch.kind === "max") {
          if (max === null || ch.value < max)
            max = ch.value;
        }
      }
      return max != null ? new Date(max) : null;
    }
  };
  ZodDate.create = (params) => {
    return new ZodDate({
      checks: [],
      coerce: params?.coerce || false,
      typeName: ZodFirstPartyTypeKind.ZodDate,
      ...processCreateParams(params)
    });
  };
  ZodSymbol = class ZodSymbol extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.symbol) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.symbol,
          received: ctx.parsedType
        });
        return INVALID;
      }
      return OK(input.data);
    }
  };
  ZodSymbol.create = (params) => {
    return new ZodSymbol({
      typeName: ZodFirstPartyTypeKind.ZodSymbol,
      ...processCreateParams(params)
    });
  };
  ZodUndefined = class ZodUndefined extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.undefined) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.undefined,
          received: ctx.parsedType
        });
        return INVALID;
      }
      return OK(input.data);
    }
  };
  ZodUndefined.create = (params) => {
    return new ZodUndefined({
      typeName: ZodFirstPartyTypeKind.ZodUndefined,
      ...processCreateParams(params)
    });
  };
  ZodNull = class ZodNull extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.null) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.null,
          received: ctx.parsedType
        });
        return INVALID;
      }
      return OK(input.data);
    }
  };
  ZodNull.create = (params) => {
    return new ZodNull({
      typeName: ZodFirstPartyTypeKind.ZodNull,
      ...processCreateParams(params)
    });
  };
  ZodAny = class ZodAny extends ZodType {
    constructor() {
      super(...arguments);
      this._any = true;
    }
    _parse(input) {
      return OK(input.data);
    }
  };
  ZodAny.create = (params) => {
    return new ZodAny({
      typeName: ZodFirstPartyTypeKind.ZodAny,
      ...processCreateParams(params)
    });
  };
  ZodUnknown = class ZodUnknown extends ZodType {
    constructor() {
      super(...arguments);
      this._unknown = true;
    }
    _parse(input) {
      return OK(input.data);
    }
  };
  ZodUnknown.create = (params) => {
    return new ZodUnknown({
      typeName: ZodFirstPartyTypeKind.ZodUnknown,
      ...processCreateParams(params)
    });
  };
  ZodNever = class ZodNever extends ZodType {
    _parse(input) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.never,
        received: ctx.parsedType
      });
      return INVALID;
    }
  };
  ZodNever.create = (params) => {
    return new ZodNever({
      typeName: ZodFirstPartyTypeKind.ZodNever,
      ...processCreateParams(params)
    });
  };
  ZodVoid = class ZodVoid extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.undefined) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.void,
          received: ctx.parsedType
        });
        return INVALID;
      }
      return OK(input.data);
    }
  };
  ZodVoid.create = (params) => {
    return new ZodVoid({
      typeName: ZodFirstPartyTypeKind.ZodVoid,
      ...processCreateParams(params)
    });
  };
  ZodArray = class ZodArray extends ZodType {
    _parse(input) {
      const { ctx, status } = this._processInputParams(input);
      const def = this._def;
      if (ctx.parsedType !== ZodParsedType.array) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.array,
          received: ctx.parsedType
        });
        return INVALID;
      }
      if (def.exactLength !== null) {
        const tooBig = ctx.data.length > def.exactLength.value;
        const tooSmall = ctx.data.length < def.exactLength.value;
        if (tooBig || tooSmall) {
          addIssueToContext(ctx, {
            code: tooBig ? ZodIssueCode.too_big : ZodIssueCode.too_small,
            minimum: tooSmall ? def.exactLength.value : undefined,
            maximum: tooBig ? def.exactLength.value : undefined,
            type: "array",
            inclusive: true,
            exact: true,
            message: def.exactLength.message
          });
          status.dirty();
        }
      }
      if (def.minLength !== null) {
        if (ctx.data.length < def.minLength.value) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: def.minLength.value,
            type: "array",
            inclusive: true,
            exact: false,
            message: def.minLength.message
          });
          status.dirty();
        }
      }
      if (def.maxLength !== null) {
        if (ctx.data.length > def.maxLength.value) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: def.maxLength.value,
            type: "array",
            inclusive: true,
            exact: false,
            message: def.maxLength.message
          });
          status.dirty();
        }
      }
      if (ctx.common.async) {
        return Promise.all([...ctx.data].map((item, i) => {
          return def.type._parseAsync(new ParseInputLazyPath(ctx, item, ctx.path, i));
        })).then((result) => {
          return ParseStatus.mergeArray(status, result);
        });
      }
      const result = [...ctx.data].map((item, i) => {
        return def.type._parseSync(new ParseInputLazyPath(ctx, item, ctx.path, i));
      });
      return ParseStatus.mergeArray(status, result);
    }
    get element() {
      return this._def.type;
    }
    min(minLength, message) {
      return new ZodArray({
        ...this._def,
        minLength: { value: minLength, message: errorUtil.toString(message) }
      });
    }
    max(maxLength, message) {
      return new ZodArray({
        ...this._def,
        maxLength: { value: maxLength, message: errorUtil.toString(message) }
      });
    }
    length(len, message) {
      return new ZodArray({
        ...this._def,
        exactLength: { value: len, message: errorUtil.toString(message) }
      });
    }
    nonempty(message) {
      return this.min(1, message);
    }
  };
  ZodArray.create = (schema, params) => {
    return new ZodArray({
      type: schema,
      minLength: null,
      maxLength: null,
      exactLength: null,
      typeName: ZodFirstPartyTypeKind.ZodArray,
      ...processCreateParams(params)
    });
  };
  ZodObject = class ZodObject extends ZodType {
    constructor() {
      super(...arguments);
      this._cached = null;
      this.nonstrict = this.passthrough;
      this.augment = this.extend;
    }
    _getCached() {
      if (this._cached !== null)
        return this._cached;
      const shape = this._def.shape();
      const keys = util.objectKeys(shape);
      this._cached = { shape, keys };
      return this._cached;
    }
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.object) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.object,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const { status, ctx } = this._processInputParams(input);
      const { shape, keys: shapeKeys } = this._getCached();
      const extraKeys = [];
      if (!(this._def.catchall instanceof ZodNever && this._def.unknownKeys === "strip")) {
        for (const key in ctx.data) {
          if (!shapeKeys.includes(key)) {
            extraKeys.push(key);
          }
        }
      }
      const pairs = [];
      for (const key of shapeKeys) {
        const keyValidator = shape[key];
        const value = ctx.data[key];
        pairs.push({
          key: { status: "valid", value: key },
          value: keyValidator._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
          alwaysSet: key in ctx.data
        });
      }
      if (this._def.catchall instanceof ZodNever) {
        const unknownKeys = this._def.unknownKeys;
        if (unknownKeys === "passthrough") {
          for (const key of extraKeys) {
            pairs.push({
              key: { status: "valid", value: key },
              value: { status: "valid", value: ctx.data[key] }
            });
          }
        } else if (unknownKeys === "strict") {
          if (extraKeys.length > 0) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.unrecognized_keys,
              keys: extraKeys
            });
            status.dirty();
          }
        } else if (unknownKeys === "strip") {} else {
          throw new Error(`Internal ZodObject error: invalid unknownKeys value.`);
        }
      } else {
        const catchall = this._def.catchall;
        for (const key of extraKeys) {
          const value = ctx.data[key];
          pairs.push({
            key: { status: "valid", value: key },
            value: catchall._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
            alwaysSet: key in ctx.data
          });
        }
      }
      if (ctx.common.async) {
        return Promise.resolve().then(async () => {
          const syncPairs = [];
          for (const pair of pairs) {
            const key = await pair.key;
            const value = await pair.value;
            syncPairs.push({
              key,
              value,
              alwaysSet: pair.alwaysSet
            });
          }
          return syncPairs;
        }).then((syncPairs) => {
          return ParseStatus.mergeObjectSync(status, syncPairs);
        });
      } else {
        return ParseStatus.mergeObjectSync(status, pairs);
      }
    }
    get shape() {
      return this._def.shape();
    }
    strict(message) {
      errorUtil.errToObj;
      return new ZodObject({
        ...this._def,
        unknownKeys: "strict",
        ...message !== undefined ? {
          errorMap: (issue, ctx) => {
            const defaultError = this._def.errorMap?.(issue, ctx).message ?? ctx.defaultError;
            if (issue.code === "unrecognized_keys")
              return {
                message: errorUtil.errToObj(message).message ?? defaultError
              };
            return {
              message: defaultError
            };
          }
        } : {}
      });
    }
    strip() {
      return new ZodObject({
        ...this._def,
        unknownKeys: "strip"
      });
    }
    passthrough() {
      return new ZodObject({
        ...this._def,
        unknownKeys: "passthrough"
      });
    }
    extend(augmentation) {
      return new ZodObject({
        ...this._def,
        shape: () => ({
          ...this._def.shape(),
          ...augmentation
        })
      });
    }
    merge(merging) {
      const merged = new ZodObject({
        unknownKeys: merging._def.unknownKeys,
        catchall: merging._def.catchall,
        shape: () => ({
          ...this._def.shape(),
          ...merging._def.shape()
        }),
        typeName: ZodFirstPartyTypeKind.ZodObject
      });
      return merged;
    }
    setKey(key, schema) {
      return this.augment({ [key]: schema });
    }
    catchall(index) {
      return new ZodObject({
        ...this._def,
        catchall: index
      });
    }
    pick(mask) {
      const shape = {};
      for (const key of util.objectKeys(mask)) {
        if (mask[key] && this.shape[key]) {
          shape[key] = this.shape[key];
        }
      }
      return new ZodObject({
        ...this._def,
        shape: () => shape
      });
    }
    omit(mask) {
      const shape = {};
      for (const key of util.objectKeys(this.shape)) {
        if (!mask[key]) {
          shape[key] = this.shape[key];
        }
      }
      return new ZodObject({
        ...this._def,
        shape: () => shape
      });
    }
    deepPartial() {
      return deepPartialify(this);
    }
    partial(mask) {
      const newShape = {};
      for (const key of util.objectKeys(this.shape)) {
        const fieldSchema = this.shape[key];
        if (mask && !mask[key]) {
          newShape[key] = fieldSchema;
        } else {
          newShape[key] = fieldSchema.optional();
        }
      }
      return new ZodObject({
        ...this._def,
        shape: () => newShape
      });
    }
    required(mask) {
      const newShape = {};
      for (const key of util.objectKeys(this.shape)) {
        if (mask && !mask[key]) {
          newShape[key] = this.shape[key];
        } else {
          const fieldSchema = this.shape[key];
          let newField = fieldSchema;
          while (newField instanceof ZodOptional) {
            newField = newField._def.innerType;
          }
          newShape[key] = newField;
        }
      }
      return new ZodObject({
        ...this._def,
        shape: () => newShape
      });
    }
    keyof() {
      return createZodEnum(util.objectKeys(this.shape));
    }
  };
  ZodObject.create = (shape, params) => {
    return new ZodObject({
      shape: () => shape,
      unknownKeys: "strip",
      catchall: ZodNever.create(),
      typeName: ZodFirstPartyTypeKind.ZodObject,
      ...processCreateParams(params)
    });
  };
  ZodObject.strictCreate = (shape, params) => {
    return new ZodObject({
      shape: () => shape,
      unknownKeys: "strict",
      catchall: ZodNever.create(),
      typeName: ZodFirstPartyTypeKind.ZodObject,
      ...processCreateParams(params)
    });
  };
  ZodObject.lazycreate = (shape, params) => {
    return new ZodObject({
      shape,
      unknownKeys: "strip",
      catchall: ZodNever.create(),
      typeName: ZodFirstPartyTypeKind.ZodObject,
      ...processCreateParams(params)
    });
  };
  ZodUnion = class ZodUnion extends ZodType {
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      const options = this._def.options;
      function handleResults(results) {
        for (const result of results) {
          if (result.result.status === "valid") {
            return result.result;
          }
        }
        for (const result of results) {
          if (result.result.status === "dirty") {
            ctx.common.issues.push(...result.ctx.common.issues);
            return result.result;
          }
        }
        const unionErrors = results.map((result) => new ZodError(result.ctx.common.issues));
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_union,
          unionErrors
        });
        return INVALID;
      }
      if (ctx.common.async) {
        return Promise.all(options.map(async (option) => {
          const childCtx = {
            ...ctx,
            common: {
              ...ctx.common,
              issues: []
            },
            parent: null
          };
          return {
            result: await option._parseAsync({
              data: ctx.data,
              path: ctx.path,
              parent: childCtx
            }),
            ctx: childCtx
          };
        })).then(handleResults);
      } else {
        let dirty = undefined;
        const issues = [];
        for (const option of options) {
          const childCtx = {
            ...ctx,
            common: {
              ...ctx.common,
              issues: []
            },
            parent: null
          };
          const result = option._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: childCtx
          });
          if (result.status === "valid") {
            return result;
          } else if (result.status === "dirty" && !dirty) {
            dirty = { result, ctx: childCtx };
          }
          if (childCtx.common.issues.length) {
            issues.push(childCtx.common.issues);
          }
        }
        if (dirty) {
          ctx.common.issues.push(...dirty.ctx.common.issues);
          return dirty.result;
        }
        const unionErrors = issues.map((issues) => new ZodError(issues));
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_union,
          unionErrors
        });
        return INVALID;
      }
    }
    get options() {
      return this._def.options;
    }
  };
  ZodUnion.create = (types, params) => {
    return new ZodUnion({
      options: types,
      typeName: ZodFirstPartyTypeKind.ZodUnion,
      ...processCreateParams(params)
    });
  };
  ZodDiscriminatedUnion = class ZodDiscriminatedUnion extends ZodType {
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.object) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.object,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const discriminator = this.discriminator;
      const discriminatorValue = ctx.data[discriminator];
      const option = this.optionsMap.get(discriminatorValue);
      if (!option) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_union_discriminator,
          options: Array.from(this.optionsMap.keys()),
          path: [discriminator]
        });
        return INVALID;
      }
      if (ctx.common.async) {
        return option._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
      } else {
        return option._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
      }
    }
    get discriminator() {
      return this._def.discriminator;
    }
    get options() {
      return this._def.options;
    }
    get optionsMap() {
      return this._def.optionsMap;
    }
    static create(discriminator, options, params) {
      const optionsMap = new Map;
      for (const type of options) {
        const discriminatorValues = getDiscriminator(type.shape[discriminator]);
        if (!discriminatorValues.length) {
          throw new Error(`A discriminator value for key \`${discriminator}\` could not be extracted from all schema options`);
        }
        for (const value of discriminatorValues) {
          if (optionsMap.has(value)) {
            throw new Error(`Discriminator property ${String(discriminator)} has duplicate value ${String(value)}`);
          }
          optionsMap.set(value, type);
        }
      }
      return new ZodDiscriminatedUnion({
        typeName: ZodFirstPartyTypeKind.ZodDiscriminatedUnion,
        discriminator,
        options,
        optionsMap,
        ...processCreateParams(params)
      });
    }
  };
  ZodIntersection = class ZodIntersection extends ZodType {
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      const handleParsed = (parsedLeft, parsedRight) => {
        if (isAborted(parsedLeft) || isAborted(parsedRight)) {
          return INVALID;
        }
        const merged = mergeValues(parsedLeft.value, parsedRight.value);
        if (!merged.valid) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_intersection_types
          });
          return INVALID;
        }
        if (isDirty(parsedLeft) || isDirty(parsedRight)) {
          status.dirty();
        }
        return { status: status.value, value: merged.data };
      };
      if (ctx.common.async) {
        return Promise.all([
          this._def.left._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          }),
          this._def.right._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          })
        ]).then(([left, right]) => handleParsed(left, right));
      } else {
        return handleParsed(this._def.left._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        }), this._def.right._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        }));
      }
    }
  };
  ZodIntersection.create = (left, right, params) => {
    return new ZodIntersection({
      left,
      right,
      typeName: ZodFirstPartyTypeKind.ZodIntersection,
      ...processCreateParams(params)
    });
  };
  ZodTuple = class ZodTuple extends ZodType {
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.array) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.array,
          received: ctx.parsedType
        });
        return INVALID;
      }
      if (ctx.data.length < this._def.items.length) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: this._def.items.length,
          inclusive: true,
          exact: false,
          type: "array"
        });
        return INVALID;
      }
      const rest = this._def.rest;
      if (!rest && ctx.data.length > this._def.items.length) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: this._def.items.length,
          inclusive: true,
          exact: false,
          type: "array"
        });
        status.dirty();
      }
      const items = [...ctx.data].map((item, itemIndex) => {
        const schema = this._def.items[itemIndex] || this._def.rest;
        if (!schema)
          return null;
        return schema._parse(new ParseInputLazyPath(ctx, item, ctx.path, itemIndex));
      }).filter((x) => !!x);
      if (ctx.common.async) {
        return Promise.all(items).then((results) => {
          return ParseStatus.mergeArray(status, results);
        });
      } else {
        return ParseStatus.mergeArray(status, items);
      }
    }
    get items() {
      return this._def.items;
    }
    rest(rest) {
      return new ZodTuple({
        ...this._def,
        rest
      });
    }
  };
  ZodTuple.create = (schemas, params) => {
    if (!Array.isArray(schemas)) {
      throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
    }
    return new ZodTuple({
      items: schemas,
      typeName: ZodFirstPartyTypeKind.ZodTuple,
      rest: null,
      ...processCreateParams(params)
    });
  };
  ZodRecord = class ZodRecord extends ZodType {
    get keySchema() {
      return this._def.keyType;
    }
    get valueSchema() {
      return this._def.valueType;
    }
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.object) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.object,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const pairs = [];
      const keyType = this._def.keyType;
      const valueType = this._def.valueType;
      for (const key in ctx.data) {
        pairs.push({
          key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, key)),
          value: valueType._parse(new ParseInputLazyPath(ctx, ctx.data[key], ctx.path, key)),
          alwaysSet: key in ctx.data
        });
      }
      if (ctx.common.async) {
        return ParseStatus.mergeObjectAsync(status, pairs);
      } else {
        return ParseStatus.mergeObjectSync(status, pairs);
      }
    }
    get element() {
      return this._def.valueType;
    }
    static create(first, second, third) {
      if (second instanceof ZodType) {
        return new ZodRecord({
          keyType: first,
          valueType: second,
          typeName: ZodFirstPartyTypeKind.ZodRecord,
          ...processCreateParams(third)
        });
      }
      return new ZodRecord({
        keyType: ZodString.create(),
        valueType: first,
        typeName: ZodFirstPartyTypeKind.ZodRecord,
        ...processCreateParams(second)
      });
    }
  };
  ZodMap = class ZodMap extends ZodType {
    get keySchema() {
      return this._def.keyType;
    }
    get valueSchema() {
      return this._def.valueType;
    }
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.map) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.map,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const keyType = this._def.keyType;
      const valueType = this._def.valueType;
      const pairs = [...ctx.data.entries()].map(([key, value], index) => {
        return {
          key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, [index, "key"])),
          value: valueType._parse(new ParseInputLazyPath(ctx, value, ctx.path, [index, "value"]))
        };
      });
      if (ctx.common.async) {
        const finalMap = new Map;
        return Promise.resolve().then(async () => {
          for (const pair of pairs) {
            const key = await pair.key;
            const value = await pair.value;
            if (key.status === "aborted" || value.status === "aborted") {
              return INVALID;
            }
            if (key.status === "dirty" || value.status === "dirty") {
              status.dirty();
            }
            finalMap.set(key.value, value.value);
          }
          return { status: status.value, value: finalMap };
        });
      } else {
        const finalMap = new Map;
        for (const pair of pairs) {
          const key = pair.key;
          const value = pair.value;
          if (key.status === "aborted" || value.status === "aborted") {
            return INVALID;
          }
          if (key.status === "dirty" || value.status === "dirty") {
            status.dirty();
          }
          finalMap.set(key.value, value.value);
        }
        return { status: status.value, value: finalMap };
      }
    }
  };
  ZodMap.create = (keyType, valueType, params) => {
    return new ZodMap({
      valueType,
      keyType,
      typeName: ZodFirstPartyTypeKind.ZodMap,
      ...processCreateParams(params)
    });
  };
  ZodSet = class ZodSet extends ZodType {
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.set) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.set,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const def = this._def;
      if (def.minSize !== null) {
        if (ctx.data.size < def.minSize.value) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: def.minSize.value,
            type: "set",
            inclusive: true,
            exact: false,
            message: def.minSize.message
          });
          status.dirty();
        }
      }
      if (def.maxSize !== null) {
        if (ctx.data.size > def.maxSize.value) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: def.maxSize.value,
            type: "set",
            inclusive: true,
            exact: false,
            message: def.maxSize.message
          });
          status.dirty();
        }
      }
      const valueType = this._def.valueType;
      function finalizeSet(elements) {
        const parsedSet = new Set;
        for (const element of elements) {
          if (element.status === "aborted")
            return INVALID;
          if (element.status === "dirty")
            status.dirty();
          parsedSet.add(element.value);
        }
        return { status: status.value, value: parsedSet };
      }
      const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
      if (ctx.common.async) {
        return Promise.all(elements).then((elements) => finalizeSet(elements));
      } else {
        return finalizeSet(elements);
      }
    }
    min(minSize, message) {
      return new ZodSet({
        ...this._def,
        minSize: { value: minSize, message: errorUtil.toString(message) }
      });
    }
    max(maxSize, message) {
      return new ZodSet({
        ...this._def,
        maxSize: { value: maxSize, message: errorUtil.toString(message) }
      });
    }
    size(size, message) {
      return this.min(size, message).max(size, message);
    }
    nonempty(message) {
      return this.min(1, message);
    }
  };
  ZodSet.create = (valueType, params) => {
    return new ZodSet({
      valueType,
      minSize: null,
      maxSize: null,
      typeName: ZodFirstPartyTypeKind.ZodSet,
      ...processCreateParams(params)
    });
  };
  ZodFunction = class ZodFunction extends ZodType {
    constructor() {
      super(...arguments);
      this.validate = this.implement;
    }
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.function) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.function,
          received: ctx.parsedType
        });
        return INVALID;
      }
      function makeArgsIssue(args, error) {
        return makeIssue({
          data: args,
          path: ctx.path,
          errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
          issueData: {
            code: ZodIssueCode.invalid_arguments,
            argumentsError: error
          }
        });
      }
      function makeReturnsIssue(returns, error) {
        return makeIssue({
          data: returns,
          path: ctx.path,
          errorMaps: [ctx.common.contextualErrorMap, ctx.schemaErrorMap, getErrorMap(), en_default].filter((x) => !!x),
          issueData: {
            code: ZodIssueCode.invalid_return_type,
            returnTypeError: error
          }
        });
      }
      const params = { errorMap: ctx.common.contextualErrorMap };
      const fn = ctx.data;
      if (this._def.returns instanceof ZodPromise) {
        const me = this;
        return OK(async function(...args) {
          const error = new ZodError([]);
          const parsedArgs = await me._def.args.parseAsync(args, params).catch((e) => {
            error.addIssue(makeArgsIssue(args, e));
            throw error;
          });
          const result = await Reflect.apply(fn, this, parsedArgs);
          const parsedReturns = await me._def.returns._def.type.parseAsync(result, params).catch((e) => {
            error.addIssue(makeReturnsIssue(result, e));
            throw error;
          });
          return parsedReturns;
        });
      } else {
        const me = this;
        return OK(function(...args) {
          const parsedArgs = me._def.args.safeParse(args, params);
          if (!parsedArgs.success) {
            throw new ZodError([makeArgsIssue(args, parsedArgs.error)]);
          }
          const result = Reflect.apply(fn, this, parsedArgs.data);
          const parsedReturns = me._def.returns.safeParse(result, params);
          if (!parsedReturns.success) {
            throw new ZodError([makeReturnsIssue(result, parsedReturns.error)]);
          }
          return parsedReturns.data;
        });
      }
    }
    parameters() {
      return this._def.args;
    }
    returnType() {
      return this._def.returns;
    }
    args(...items) {
      return new ZodFunction({
        ...this._def,
        args: ZodTuple.create(items).rest(ZodUnknown.create())
      });
    }
    returns(returnType) {
      return new ZodFunction({
        ...this._def,
        returns: returnType
      });
    }
    implement(func) {
      const validatedFunc = this.parse(func);
      return validatedFunc;
    }
    strictImplement(func) {
      const validatedFunc = this.parse(func);
      return validatedFunc;
    }
    static create(args, returns, params) {
      return new ZodFunction({
        args: args ? args : ZodTuple.create([]).rest(ZodUnknown.create()),
        returns: returns || ZodUnknown.create(),
        typeName: ZodFirstPartyTypeKind.ZodFunction,
        ...processCreateParams(params)
      });
    }
  };
  ZodLazy = class ZodLazy extends ZodType {
    get schema() {
      return this._def.getter();
    }
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      const lazySchema = this._def.getter();
      return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
    }
  };
  ZodLazy.create = (getter, params) => {
    return new ZodLazy({
      getter,
      typeName: ZodFirstPartyTypeKind.ZodLazy,
      ...processCreateParams(params)
    });
  };
  ZodLiteral = class ZodLiteral extends ZodType {
    _parse(input) {
      if (input.data !== this._def.value) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          received: ctx.data,
          code: ZodIssueCode.invalid_literal,
          expected: this._def.value
        });
        return INVALID;
      }
      return { status: "valid", value: input.data };
    }
    get value() {
      return this._def.value;
    }
  };
  ZodLiteral.create = (value, params) => {
    return new ZodLiteral({
      value,
      typeName: ZodFirstPartyTypeKind.ZodLiteral,
      ...processCreateParams(params)
    });
  };
  ZodEnum = class ZodEnum extends ZodType {
    _parse(input) {
      if (typeof input.data !== "string") {
        const ctx = this._getOrReturnCtx(input);
        const expectedValues = this._def.values;
        addIssueToContext(ctx, {
          expected: util.joinValues(expectedValues),
          received: ctx.parsedType,
          code: ZodIssueCode.invalid_type
        });
        return INVALID;
      }
      if (!this._cache) {
        this._cache = new Set(this._def.values);
      }
      if (!this._cache.has(input.data)) {
        const ctx = this._getOrReturnCtx(input);
        const expectedValues = this._def.values;
        addIssueToContext(ctx, {
          received: ctx.data,
          code: ZodIssueCode.invalid_enum_value,
          options: expectedValues
        });
        return INVALID;
      }
      return OK(input.data);
    }
    get options() {
      return this._def.values;
    }
    get enum() {
      const enumValues = {};
      for (const val of this._def.values) {
        enumValues[val] = val;
      }
      return enumValues;
    }
    get Values() {
      const enumValues = {};
      for (const val of this._def.values) {
        enumValues[val] = val;
      }
      return enumValues;
    }
    get Enum() {
      const enumValues = {};
      for (const val of this._def.values) {
        enumValues[val] = val;
      }
      return enumValues;
    }
    extract(values, newDef = this._def) {
      return ZodEnum.create(values, {
        ...this._def,
        ...newDef
      });
    }
    exclude(values, newDef = this._def) {
      return ZodEnum.create(this.options.filter((opt) => !values.includes(opt)), {
        ...this._def,
        ...newDef
      });
    }
  };
  ZodEnum.create = createZodEnum;
  ZodNativeEnum = class ZodNativeEnum extends ZodType {
    _parse(input) {
      const nativeEnumValues = util.getValidEnumValues(this._def.values);
      const ctx = this._getOrReturnCtx(input);
      if (ctx.parsedType !== ZodParsedType.string && ctx.parsedType !== ZodParsedType.number) {
        const expectedValues = util.objectValues(nativeEnumValues);
        addIssueToContext(ctx, {
          expected: util.joinValues(expectedValues),
          received: ctx.parsedType,
          code: ZodIssueCode.invalid_type
        });
        return INVALID;
      }
      if (!this._cache) {
        this._cache = new Set(util.getValidEnumValues(this._def.values));
      }
      if (!this._cache.has(input.data)) {
        const expectedValues = util.objectValues(nativeEnumValues);
        addIssueToContext(ctx, {
          received: ctx.data,
          code: ZodIssueCode.invalid_enum_value,
          options: expectedValues
        });
        return INVALID;
      }
      return OK(input.data);
    }
    get enum() {
      return this._def.values;
    }
  };
  ZodNativeEnum.create = (values, params) => {
    return new ZodNativeEnum({
      values,
      typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
      ...processCreateParams(params)
    });
  };
  ZodPromise = class ZodPromise extends ZodType {
    unwrap() {
      return this._def.type;
    }
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      if (ctx.parsedType !== ZodParsedType.promise && ctx.common.async === false) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.promise,
          received: ctx.parsedType
        });
        return INVALID;
      }
      const promisified = ctx.parsedType === ZodParsedType.promise ? ctx.data : Promise.resolve(ctx.data);
      return OK(promisified.then((data) => {
        return this._def.type.parseAsync(data, {
          path: ctx.path,
          errorMap: ctx.common.contextualErrorMap
        });
      }));
    }
  };
  ZodPromise.create = (schema, params) => {
    return new ZodPromise({
      type: schema,
      typeName: ZodFirstPartyTypeKind.ZodPromise,
      ...processCreateParams(params)
    });
  };
  ZodEffects = class ZodEffects extends ZodType {
    innerType() {
      return this._def.schema;
    }
    sourceType() {
      return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
    }
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      const effect = this._def.effect || null;
      const checkCtx = {
        addIssue: (arg) => {
          addIssueToContext(ctx, arg);
          if (arg.fatal) {
            status.abort();
          } else {
            status.dirty();
          }
        },
        get path() {
          return ctx.path;
        }
      };
      checkCtx.addIssue = checkCtx.addIssue.bind(checkCtx);
      if (effect.type === "preprocess") {
        const processed = effect.transform(ctx.data, checkCtx);
        if (ctx.common.async) {
          return Promise.resolve(processed).then(async (processed) => {
            if (status.value === "aborted")
              return INVALID;
            const result = await this._def.schema._parseAsync({
              data: processed,
              path: ctx.path,
              parent: ctx
            });
            if (result.status === "aborted")
              return INVALID;
            if (result.status === "dirty")
              return DIRTY(result.value);
            if (status.value === "dirty")
              return DIRTY(result.value);
            return result;
          });
        } else {
          if (status.value === "aborted")
            return INVALID;
          const result = this._def.schema._parseSync({
            data: processed,
            path: ctx.path,
            parent: ctx
          });
          if (result.status === "aborted")
            return INVALID;
          if (result.status === "dirty")
            return DIRTY(result.value);
          if (status.value === "dirty")
            return DIRTY(result.value);
          return result;
        }
      }
      if (effect.type === "refinement") {
        const executeRefinement = (acc) => {
          const result = effect.refinement(acc, checkCtx);
          if (ctx.common.async) {
            return Promise.resolve(result);
          }
          if (result instanceof Promise) {
            throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
          }
          return acc;
        };
        if (ctx.common.async === false) {
          const inner = this._def.schema._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          });
          if (inner.status === "aborted")
            return INVALID;
          if (inner.status === "dirty")
            status.dirty();
          executeRefinement(inner.value);
          return { status: status.value, value: inner.value };
        } else {
          return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
            if (inner.status === "aborted")
              return INVALID;
            if (inner.status === "dirty")
              status.dirty();
            return executeRefinement(inner.value).then(() => {
              return { status: status.value, value: inner.value };
            });
          });
        }
      }
      if (effect.type === "transform") {
        if (ctx.common.async === false) {
          const base = this._def.schema._parseSync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          });
          if (!isValid2(base))
            return INVALID;
          const result = effect.transform(base.value, checkCtx);
          if (result instanceof Promise) {
            throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
          }
          return { status: status.value, value: result };
        } else {
          return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base) => {
            if (!isValid2(base))
              return INVALID;
            return Promise.resolve(effect.transform(base.value, checkCtx)).then((result) => ({
              status: status.value,
              value: result
            }));
          });
        }
      }
      util.assertNever(effect);
    }
  };
  ZodEffects.create = (schema, effect, params) => {
    return new ZodEffects({
      schema,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect,
      ...processCreateParams(params)
    });
  };
  ZodEffects.createWithPreprocess = (preprocess, schema, params) => {
    return new ZodEffects({
      schema,
      effect: { type: "preprocess", transform: preprocess },
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      ...processCreateParams(params)
    });
  };
  ZodOptional = class ZodOptional extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType === ZodParsedType.undefined) {
        return OK(undefined);
      }
      return this._def.innerType._parse(input);
    }
    unwrap() {
      return this._def.innerType;
    }
  };
  ZodOptional.create = (type, params) => {
    return new ZodOptional({
      innerType: type,
      typeName: ZodFirstPartyTypeKind.ZodOptional,
      ...processCreateParams(params)
    });
  };
  ZodNullable = class ZodNullable extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType === ZodParsedType.null) {
        return OK(null);
      }
      return this._def.innerType._parse(input);
    }
    unwrap() {
      return this._def.innerType;
    }
  };
  ZodNullable.create = (type, params) => {
    return new ZodNullable({
      innerType: type,
      typeName: ZodFirstPartyTypeKind.ZodNullable,
      ...processCreateParams(params)
    });
  };
  ZodDefault = class ZodDefault extends ZodType {
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      let data = ctx.data;
      if (ctx.parsedType === ZodParsedType.undefined) {
        data = this._def.defaultValue();
      }
      return this._def.innerType._parse({
        data,
        path: ctx.path,
        parent: ctx
      });
    }
    removeDefault() {
      return this._def.innerType;
    }
  };
  ZodDefault.create = (type, params) => {
    return new ZodDefault({
      innerType: type,
      typeName: ZodFirstPartyTypeKind.ZodDefault,
      defaultValue: typeof params.default === "function" ? params.default : () => params.default,
      ...processCreateParams(params)
    });
  };
  ZodCatch = class ZodCatch extends ZodType {
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      const newCtx = {
        ...ctx,
        common: {
          ...ctx.common,
          issues: []
        }
      };
      const result = this._def.innerType._parse({
        data: newCtx.data,
        path: newCtx.path,
        parent: {
          ...newCtx
        }
      });
      if (isAsync(result)) {
        return result.then((result) => {
          return {
            status: "valid",
            value: result.status === "valid" ? result.value : this._def.catchValue({
              get error() {
                return new ZodError(newCtx.common.issues);
              },
              input: newCtx.data
            })
          };
        });
      } else {
        return {
          status: "valid",
          value: result.status === "valid" ? result.value : this._def.catchValue({
            get error() {
              return new ZodError(newCtx.common.issues);
            },
            input: newCtx.data
          })
        };
      }
    }
    removeCatch() {
      return this._def.innerType;
    }
  };
  ZodCatch.create = (type, params) => {
    return new ZodCatch({
      innerType: type,
      typeName: ZodFirstPartyTypeKind.ZodCatch,
      catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
      ...processCreateParams(params)
    });
  };
  ZodNaN = class ZodNaN extends ZodType {
    _parse(input) {
      const parsedType = this._getType(input);
      if (parsedType !== ZodParsedType.nan) {
        const ctx = this._getOrReturnCtx(input);
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_type,
          expected: ZodParsedType.nan,
          received: ctx.parsedType
        });
        return INVALID;
      }
      return { status: "valid", value: input.data };
    }
  };
  ZodNaN.create = (params) => {
    return new ZodNaN({
      typeName: ZodFirstPartyTypeKind.ZodNaN,
      ...processCreateParams(params)
    });
  };
  BRAND = Symbol("zod_brand");
  ZodBranded = class ZodBranded extends ZodType {
    _parse(input) {
      const { ctx } = this._processInputParams(input);
      const data = ctx.data;
      return this._def.type._parse({
        data,
        path: ctx.path,
        parent: ctx
      });
    }
    unwrap() {
      return this._def.type;
    }
  };
  ZodPipeline = class ZodPipeline extends ZodType {
    _parse(input) {
      const { status, ctx } = this._processInputParams(input);
      if (ctx.common.async) {
        const handleAsync = async () => {
          const inResult = await this._def.in._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: ctx
          });
          if (inResult.status === "aborted")
            return INVALID;
          if (inResult.status === "dirty") {
            status.dirty();
            return DIRTY(inResult.value);
          } else {
            return this._def.out._parseAsync({
              data: inResult.value,
              path: ctx.path,
              parent: ctx
            });
          }
        };
        return handleAsync();
      } else {
        const inResult = this._def.in._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inResult.status === "aborted")
          return INVALID;
        if (inResult.status === "dirty") {
          status.dirty();
          return {
            status: "dirty",
            value: inResult.value
          };
        } else {
          return this._def.out._parseSync({
            data: inResult.value,
            path: ctx.path,
            parent: ctx
          });
        }
      }
    }
    static create(a, b) {
      return new ZodPipeline({
        in: a,
        out: b,
        typeName: ZodFirstPartyTypeKind.ZodPipeline
      });
    }
  };
  ZodReadonly = class ZodReadonly extends ZodType {
    _parse(input) {
      const result = this._def.innerType._parse(input);
      const freeze = (data) => {
        if (isValid2(data)) {
          data.value = Object.freeze(data.value);
        }
        return data;
      };
      return isAsync(result) ? result.then((data) => freeze(data)) : freeze(result);
    }
    unwrap() {
      return this._def.innerType;
    }
  };
  ZodReadonly.create = (type, params) => {
    return new ZodReadonly({
      innerType: type,
      typeName: ZodFirstPartyTypeKind.ZodReadonly,
      ...processCreateParams(params)
    });
  };
  late = {
    object: ZodObject.lazycreate
  };
  (function(ZodFirstPartyTypeKind) {
    ZodFirstPartyTypeKind["ZodString"] = "ZodString";
    ZodFirstPartyTypeKind["ZodNumber"] = "ZodNumber";
    ZodFirstPartyTypeKind["ZodNaN"] = "ZodNaN";
    ZodFirstPartyTypeKind["ZodBigInt"] = "ZodBigInt";
    ZodFirstPartyTypeKind["ZodBoolean"] = "ZodBoolean";
    ZodFirstPartyTypeKind["ZodDate"] = "ZodDate";
    ZodFirstPartyTypeKind["ZodSymbol"] = "ZodSymbol";
    ZodFirstPartyTypeKind["ZodUndefined"] = "ZodUndefined";
    ZodFirstPartyTypeKind["ZodNull"] = "ZodNull";
    ZodFirstPartyTypeKind["ZodAny"] = "ZodAny";
    ZodFirstPartyTypeKind["ZodUnknown"] = "ZodUnknown";
    ZodFirstPartyTypeKind["ZodNever"] = "ZodNever";
    ZodFirstPartyTypeKind["ZodVoid"] = "ZodVoid";
    ZodFirstPartyTypeKind["ZodArray"] = "ZodArray";
    ZodFirstPartyTypeKind["ZodObject"] = "ZodObject";
    ZodFirstPartyTypeKind["ZodUnion"] = "ZodUnion";
    ZodFirstPartyTypeKind["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
    ZodFirstPartyTypeKind["ZodIntersection"] = "ZodIntersection";
    ZodFirstPartyTypeKind["ZodTuple"] = "ZodTuple";
    ZodFirstPartyTypeKind["ZodRecord"] = "ZodRecord";
    ZodFirstPartyTypeKind["ZodMap"] = "ZodMap";
    ZodFirstPartyTypeKind["ZodSet"] = "ZodSet";
    ZodFirstPartyTypeKind["ZodFunction"] = "ZodFunction";
    ZodFirstPartyTypeKind["ZodLazy"] = "ZodLazy";
    ZodFirstPartyTypeKind["ZodLiteral"] = "ZodLiteral";
    ZodFirstPartyTypeKind["ZodEnum"] = "ZodEnum";
    ZodFirstPartyTypeKind["ZodEffects"] = "ZodEffects";
    ZodFirstPartyTypeKind["ZodNativeEnum"] = "ZodNativeEnum";
    ZodFirstPartyTypeKind["ZodOptional"] = "ZodOptional";
    ZodFirstPartyTypeKind["ZodNullable"] = "ZodNullable";
    ZodFirstPartyTypeKind["ZodDefault"] = "ZodDefault";
    ZodFirstPartyTypeKind["ZodCatch"] = "ZodCatch";
    ZodFirstPartyTypeKind["ZodPromise"] = "ZodPromise";
    ZodFirstPartyTypeKind["ZodBranded"] = "ZodBranded";
    ZodFirstPartyTypeKind["ZodPipeline"] = "ZodPipeline";
    ZodFirstPartyTypeKind["ZodReadonly"] = "ZodReadonly";
  })(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
  stringType = ZodString.create;
  numberType = ZodNumber.create;
  nanType = ZodNaN.create;
  bigIntType = ZodBigInt.create;
  booleanType = ZodBoolean.create;
  dateType = ZodDate.create;
  symbolType = ZodSymbol.create;
  undefinedType = ZodUndefined.create;
  nullType = ZodNull.create;
  anyType = ZodAny.create;
  unknownType = ZodUnknown.create;
  neverType = ZodNever.create;
  voidType = ZodVoid.create;
  arrayType = ZodArray.create;
  objectType = ZodObject.create;
  strictObjectType = ZodObject.strictCreate;
  unionType = ZodUnion.create;
  discriminatedUnionType = ZodDiscriminatedUnion.create;
  intersectionType = ZodIntersection.create;
  tupleType = ZodTuple.create;
  recordType = ZodRecord.create;
  mapType = ZodMap.create;
  setType = ZodSet.create;
  functionType = ZodFunction.create;
  lazyType = ZodLazy.create;
  literalType = ZodLiteral.create;
  enumType = ZodEnum.create;
  nativeEnumType = ZodNativeEnum.create;
  promiseType = ZodPromise.create;
  effectsType = ZodEffects.create;
  optionalType = ZodOptional.create;
  nullableType = ZodNullable.create;
  preprocessType = ZodEffects.createWithPreprocess;
  pipelineType = ZodPipeline.create;
});

// node_modules/zod/v3/external.js
var init_external = __esm(() => {
  init_errors();
  init_parseUtil();
  init_typeAliases();
  init_util();
  init_types();
  init_ZodError();
});

// node_modules/zod/index.js
var init_zod = __esm(() => {
  init_external();
  init_external();
});

// src/flightdeck-pg/context-contract.ts
function contextId(value) {
  return id.parse(value);
}
function artifactContextUrl(target) {
  const parsed = artifactTargetSchema.parse(target);
  return `${parsed.origin}/artifacts/${parsed.project}/${parsed.artifact}/`;
}
var id, title, contextVersionSchema, order, slug, artifactTargetSchema, contextLinkSchema, contextCreateSchema, contextUpdateSchema, contextDeleteSchema, contextRouteSchema, contextPageSizeSchema;
var init_context_contract = __esm(() => {
  init_zod();
  id = stringType().uuid();
  title = stringType().trim().min(1).max(256);
  contextVersionSchema = numberType().int().positive();
  order = numberType().int().nonnegative().max(2147483646);
  slug = stringType().regex(/^[A-Za-z0-9_-]{1,128}$/);
  artifactTargetSchema = objectType({
    origin: stringType().superRefine((value, ctx) => {
      try {
        const url = new URL(value);
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || !["", "/"].includes(url.pathname) || url.search || url.hash)
          throw new Error;
      } catch {
        ctx.addIssue({ code: "custom", message: "Expected HTTP(S) origin without credentials, path, query or fragment" });
      }
    }).transform((value) => new URL(value).origin),
    project: slug,
    artifact: slug,
    page: literalType("index.html"),
    version_policy: literalType("latest")
  }).strict();
  contextLinkSchema = discriminatedUnionType("target_type", [
    objectType({ target_type: literalType("doc"), target: objectType({ record_id: id }).strict(), sort_order: order.optional() }).strict(),
    objectType({ target_type: literalType("file"), target: objectType({ record_id: id }).strict(), sort_order: order.optional() }).strict(),
    objectType({ target_type: literalType("task"), target: objectType({ record_id: id }).strict(), sort_order: order.optional() }).strict(),
    objectType({ target_type: literalType("artifact"), target: artifactTargetSchema, sort_order: order.optional() }).strict()
  ]);
  contextCreateSchema = objectType({ title, parent_id: id.nullable().optional(), sort_order: order.optional() }).strict();
  contextUpdateSchema = objectType({
    expected_row_version: contextVersionSchema,
    title: title.optional(),
    parent_id: id.nullable().optional(),
    sort_order: order.optional()
  }).strict().refine((value) => value.title !== undefined || value.parent_id !== undefined || value.sort_order !== undefined, "An edit is required");
  contextDeleteSchema = objectType({
    confirmation_token: stringType().regex(/^[a-f0-9]{64}$/),
    confirmed: literalType(true).describe("Explicit confirmation after preview and actual user deletion authorization")
  }).strict();
  contextRouteSchema = objectType({ workspace_id: id, scope_id: id });
  contextPageSizeSchema = numberType().int().min(1).max(200);
});

// src/flightdeck-pg/context-operations.ts
async function executeContextOperation(client, operation, params) {
  switch (operation) {
    case "list": {
      const p = contextOperations.list.schema.parse(params);
      return client.list(p.workspace_id, p.scope_id, p.limit);
    }
    case "read": {
      const p = contextOperations.read.schema.parse(params);
      return client.read(p.workspace_id, p.scope_id, p.component_id);
    }
    case "path": {
      const p = contextOperations.path.schema.parse(params);
      return client.pathTo(p.workspace_id, p.scope_id, p.component_id);
    }
    case "references": {
      const p = contextOperations.references.schema.parse(params);
      return client.references(p.workspace_id, p.scope_id, p.component_id, p.limit);
    }
    case "reference": {
      const p = contextOperations.reference.schema.parse(params);
      return client.reference(p.workspace_id, p.scope_id, p.component_id, p.reference_id);
    }
    case "create": {
      const p = contextOperations.create.schema.parse(params);
      return client.create(p.workspace_id, p.scope_id, p.input);
    }
    case "update": {
      const p = contextOperations.update.schema.parse(params);
      return client.update(p.workspace_id, p.scope_id, p.component_id, p.input);
    }
    case "link": {
      const p = contextOperations.link.schema.parse(params);
      return client.link(p.workspace_id, p.scope_id, p.component_id, p.input);
    }
    case "unlink": {
      const p = contextOperations.unlink.schema.parse(params);
      return client.unlink(p.workspace_id, p.scope_id, p.component_id, p.reference_id, p.expected_row_version);
    }
    case "delete_preview": {
      const p = contextOperations.delete_preview.schema.parse(params);
      return client.deletePreview(p.workspace_id, p.scope_id, p.component_id);
    }
    case "confirmed_delete": {
      const p = contextOperations.confirmed_delete.schema.parse(params);
      return client.confirmedDelete(p.workspace_id, p.scope_id, p.component_id, p.input);
    }
  }
}
var route, component, reference, contextOperations;
var init_context_operations = __esm(() => {
  init_zod();
  init_context_contract();
  route = contextRouteSchema.shape;
  component = { ...route, component_id: stringType().uuid() };
  reference = { ...component, reference_id: stringType().uuid() };
  contextOperations = {
    list: { schema: objectType({ ...route, limit: contextPageSizeSchema.optional() }).strict(), description: "List every page of scope components. Existing scope visibility required." },
    read: { schema: objectType(component).strict(), description: "Read one component from the complete current scope structure." },
    path: { schema: objectType(component).strict(), description: "Read ancestors, useful siblings and direct children without loading source documents." },
    references: { schema: objectType({ ...component, limit: contextPageSizeSchema.optional() }).strict(), description: "List every page of direct references with ACL-checked resolution." },
    reference: { schema: objectType(reference).strict(), description: "Read a selected authoritative doc/file/task through its normal ACL route; artifact returns a follow-latest navigation descriptor without fetching private catalogs. Unavailable targets are neutral." },
    create: { schema: objectType({ ...route, input: contextCreateSchema }).strict(), description: "Create a root or child. Requires context.edit or scope.manage and visibility; being an agent grants no authority." },
    update: { schema: objectType({ ...component, input: contextUpdateSchema }).strict(), description: "Rename, reorder or reparent with expected row version. context.edit or scope.manage required; conflicts must be surfaced." },
    link: { schema: objectType({ ...component, input: contextLinkSchema }).strict(), description: "Attach a typed reference under context.edit or scope.manage and target ACLs. A link never grants target access." },
    unlink: { schema: objectType({ ...reference, expected_row_version: contextVersionSchema }).strict(), description: "Remove only this reference link with expected row version and context.edit or scope.manage. Target content remains." },
    delete_preview: { schema: objectType(component).strict(), description: "Preview exact subtree and reference counts/token under context.edit or scope.manage. Preview is not deletion authorization." },
    confirmed_delete: { schema: objectType({ ...component, input: contextDeleteSchema }).strict(), description: "Delete the previewed subtree only after actual user authorization and explicit confirmation/token. Linked content survives. Changed preview conflicts require new preview and confirmation; no offline queue." }
  };
});

// src/flightdeck-pg/context-cli.ts
import { readFileSync } from "fs";
async function runContextCli(client, args, flags) {
  const action = args[1]?.replaceAll("-", "_");
  if (!action || !Object.hasOwn(contextOperations, action))
    throw new Error("Unknown context-tree command. Use context-tree help.");
  const get = (flag) => typeof flags.get(flag) === "string" ? flags.get(flag) : undefined;
  const params = { workspace_id: get("--workspace"), scope_id: get("--scope") };
  if (!["list", "create"].includes(action))
    params.component_id = args[2];
  if (["reference", "unlink"].includes(action))
    params.reference_id = get("--reference");
  if (["list", "references"].includes(action) && flags.has("--limit"))
    params.limit = Number(get("--limit"));
  if (["create", "update", "link"].includes(action)) {
    const path = get("--json-file");
    if (!path)
      throw new Error("--json-file is required");
    params.input = JSON.parse(readFileSync(path, "utf8"));
  }
  if (action === "unlink")
    params.expected_row_version = Number(get("--expected-row-version"));
  if (action === "confirmed_delete")
    params.input = { confirmation_token: get("--confirmation-token"), confirmed: flags.get("--confirm") === true };
  return executeContextOperation(client, action, params);
}
var contextCliHelp = `Context Tree (explicit --workspace and --scope required):
  context-tree list [--limit 200]             All pages; limit is page size
  context-tree read|path|references <component-id>
  context-tree reference <component-id> --reference <reference-id>
  context-tree create --json-file <create.json>
  context-tree update|link <component-id> --json-file <input.json>
  context-tree unlink <component-id> --reference <reference-id> --expected-row-version <n>
  context-tree delete-preview <component-id>
  context-tree confirmed-delete <component-id> --confirmation-token <preview-token> --confirm
Use --json for identity/capabilities/errors and counts. Edits require context.edit or scope.manage.
Create JSON: {"title":"API","parent_id":null}
Update JSON: {"expected_row_version":1,"title":"Transport"}
Link JSON: {"target_type":"doc","target":{"record_id":"<document-id>"}}
Delete requires actual user authorization, a current preview and --confirm.
No automatic retry, default token, target-access grant or destructive offline queue.`;
var init_context_cli = __esm(() => {
  init_context_operations();
});

// src/flightdeck-pg/cli-help.ts
function usageText() {
  return `${contextCliHelp}

Ambulando Flight Deck CLI (wingman compatible)

Usage:
  ambulando flightdeck context --json
  ambulando flightdeck status --json
  ambulando flightdeck scopes list --workspace <workspace-id> --json
  ambulando flightdeck channels list --workspace <workspace-id> --scope <scope-id> --json
  ambulando flightdeck channel show <channel-id> --workspace <workspace-id> --json
  ambulando flightdeck message show <message-id> --workspace <workspace-id> --json
    Resolves channel#message chat references to their canonical thread.
  ambulando flightdeck threads list --workspace <workspace-id> --channel <channel-id> --json
  ambulando flightdeck docs list --workspace <workspace-id> --channel <channel-id> --json
  ambulando flightdeck files list --workspace <workspace-id> --channel <channel-id> --json
  ambulando flightdeck attachment download <storage-id> --message <message-id> --workspace <workspace-id> --out ./image.png --json
    Verifies source-message attachment membership, uses authenticated storage, refuses overwrite.
    Then use the harness image reader on the saved path (Claude Read; Codex view_image).
  ambulando flightdeck workspaces list --json
    Global workspace listing may be denied in a bound session. Discover channels inside its workspace/scope instead.
  ambulando flightdeck tasks list --workspace <workspace-id> --channel <channel-id> [--cursor <opaque-cursor>] [--limit 100] --json
  ambulando flightdeck task show <task-id> --workspace <workspace-id> --json
  ambulando flightdeck task comment <task-id> --workspace <workspace-id> --body "..." --json
  ambulando flightdeck task state <task-id> --workspace <workspace-id> --state in_progress --json
  ambulando flightdeck task move <task-id> --workspace <workspace-id> --destination-channel <channel-id> [--destination-scope <scope-id>] --json
  ambulando flightdeck thread read <thread-id> --workspace <workspace-id> --channel <channel-id> [--limit <page-size>] --json
    Reads all effective transcript pages; --limit is page size (1\u2013500, default 200), not a total cap.
  ambulando flightdeck task comments <task-id> --workspace <workspace-id> [--cursor <cursor>] [--all] --json
  ambulando flightdeck doc comments <doc-id> --workspace <workspace-id> [--cursor <cursor>] [--all] --json
    Single-page output explicitly reports partial/complete. --all fails on repeated rows/cursors.
  ambulando flightdeck thread create --workspace <workspace-id> --channel <channel-id> --body "..." --json
  ambulando flightdeck thread rename <thread-id> --workspace <workspace-id> --title "..." --json
  ambulando flightdeck file download <file-id> --workspace <workspace-id> --out ./file.bin --json
    Verifies size and SHA-256; refuses to overwrite existing output.
  ambulando flightdeck chat reply --workspace <workspace-id> --channel <channel-id> --thread <thread-id> --body "..." --json
    Chat replies and task/document comments accept --mentions-json '[{"type":"agent","npub":"npub1\u2026","label":"Name"}]' (visible canonical tags are added from the same entries).
  ambulando flightdeck doc create --workspace <workspace-id> --channel <channel-id> --title "..." --body-file file.md --json
  ambulando flightdeck doc download <doc-ref> --workspace <workspace-id> --out ./tmp/design.md --json
  ambulando flightdeck doc move <doc-id> --workspace <workspace-id> --destination-channel <channel-id> [--destination-scope <scope-id>] --json
  ambulando flightdeck attachment blossom <storage-id> --message <message-id> --workspace <workspace-id> --json
  ambulando flightdeck attachment publish <storage-id> --message <message-id> --public --workspace <workspace-id> --json
  ambulando flightdeck attachment unpublish <storage-id> --message <message-id> --workspace <workspace-id> --json
  ambulando flightdeck file blossom <file-id> --workspace <workspace-id> --json
  ambulando flightdeck file publish <file-id> --version <version-id> --public --workspace <workspace-id> --json
  ambulando flightdeck file unpublish <file-id> --version <version-id> --workspace <workspace-id> --json
  ambulando flightdeck file upload --workspace <workspace-id> --channel <channel-id> --path ./artifact.png --json
  ambulando flightdeck workroom show <workroom-id> --workspace <workspace-id> --json
  ambulando flightdeck workroom event <workroom-id> --workspace <workspace-id> --type pr_ready --title "PR ready" --json
  ambulando flightdeck workroom link <workroom-id> --workspace <workspace-id> --link-type pull_request --target-type pull_request --external-url https://github.com/org/repo/pull/1 --json
  ambulando flightdeck workroom approval-request <workroom-id> --workspace <workspace-id> --repo org/repo --to-branch deployed --commit abc123 --json

Agent sessions automatically use the capability broker and hydrate omitted
Tower, app, workspace, channel, thread, task, and scope values from dispatch
context. Use --bot-crypto to require broker mode explicitly. --key and
WINGMAN_NSEC are operator-only.`;
}
var init_cli_help = __esm(() => {
  init_context_cli();
});

// src/mcp/flightdeck-mentions.ts
function canonicalMentionTag(mention) {
  return `@[${mention.label}](mention:${mention.type}:${mention.npub})`;
}
function isNpub(value) {
  try {
    return nip19_exports.decode(value).type === "npub";
  } catch {
    return false;
  }
}
function parseFlightDeckMentions(value) {
  if (value === undefined || value === null)
    return { mentions: [] };
  if (!Array.isArray(value))
    return { error: "mentions must be an array of { type, npub, label }" };
  const mentions = [];
  const seen = new Set;
  for (const [index, item] of value.entries()) {
    const entry = item;
    const type = entry?.type;
    const npub = typeof entry?.npub === "string" ? entry.npub.trim() : "";
    const label = typeof entry?.label === "string" ? entry.label.trim() : "";
    if (type !== "agent" && type !== "person")
      return { error: `mentions.${index}.type must be agent or person` };
    if (!isNpub(npub))
      return { error: `mentions.${index}.npub must be a full valid npub` };
    if (!label || label.length > LABEL_MAX || /[[\]()]/.test(label))
      return { error: `mentions.${index}.label must be 1-${LABEL_MAX} characters without brackets` };
    if (seen.has(npub))
      continue;
    seen.add(npub);
    mentions.push({ type, npub, label });
  }
  return { mentions };
}
var LABEL_MAX = 120;
var init_flightdeck_mentions = __esm(() => {
  init_esm();
});

// src/flightdeck-pg/mentions.ts
function parseCliMentions(raw) {
  if (raw === null)
    return [];
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("--mentions-json must be a JSON array of actor mentions.");
  }
  if (!Array.isArray(value))
    throw new Error("--mentions-json must be a JSON array of actor mentions.");
  const parsed = parseFlightDeckMentions(value);
  if ("error" in parsed)
    throw new Error(parsed.error);
  return parsed.mentions;
}
function withCliMentions(body, mentions = []) {
  for (const mention of mentions) {
    const tag = canonicalMentionTag(mention);
    if (!body.includes(tag))
      body = `${body}

${tag}`;
  }
  const routed = new Set(mentions.map((mention) => `${mention.type}:${mention.npub}`));
  for (const match of body.matchAll(/@\[[^\]]+\]\(mention:(agent|person):([^\)]+)\)/g)) {
    if (!routed.has(`${match[1]}:${match[2]}`))
      throw new Error("Visible actor mention requires a matching --mentions-json entry.");
  }
  return { body, mentions };
}
var init_mentions = __esm(() => {
  init_flightdeck_mentions();
});

// src/ambulando/cli-options.ts
var freshAppCommandOptions;
var init_cli_options = __esm(() => {
  freshAppCommandOptions = {
    "task list": "channel scope cursor limit",
    "task assign": "agent npub unassign",
    "doc get": "",
    "doc update": "title body-file base-row-version base-version-id base-body-sha256-hex captured-base-json",
    "file get": "version",
    "goal get": "",
    "goal show": ""
  };
});

// src/flightdeck-pg/cli-options.ts
function parseOptions(argv, bodySwitch) {
  const flags = new Map;
  const positionals = [];
  const known = new Set((common + " " + Object.values(commands).join(" ")).split(" "));
  for (let index = 0;index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith("-")) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (!arg.startsWith("--") || !known.has(name))
      throw new Error(`Unknown option: ${arg}`);
    if (flags.has(arg))
      throw new Error(`Duplicate option: ${arg}`);
    if (booleanFlags.has(name)) {
      flags.set(arg, true);
      continue;
    }
    if (name === "body" && bodySwitch) {
      flags.set(arg, true);
      continue;
    }
    const value = argv[++index];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`${arg} requires a value.`);
    flags.set(arg, value);
  }
  if (!positionals.length || positionals[0] === "help") {
    if (positionals.length > 1)
      throw new Error("Surplus arguments after help.");
    return { positionals, flags };
  }
  const command = ["context", "status", "doc-download"].includes(positionals[0]) ? positionals[0] : positionals.slice(0, 2).join(" ");
  if (!Object.hasOwn(commands, command))
    throw new Error(`Unknown flightdeck command: ${command}`);
  if (flags.has("--body") && command === "doc show" !== (flags.get("--body") === true))
    throw new Error("--body is a switch for doc show and requires text for writes.");
  const allowed = new Set((common + " " + commands[command]).split(" ").map((name) => `--${name}`));
  for (const flag of flags.keys())
    if (!allowed.has(flag))
      throw new Error(`Unsupported option ${flag} for ${command}.`);
  const max = command === "doc-download" ? 3 : command.split(" ").length + (noId.has(command) ? 0 : 1);
  if (positionals.length > max)
    throw new Error(`Surplus arguments for ${command}: ${positionals.slice(max).join(" ")}`);
  return { positionals, flags };
}
function parseFlightDeckOptions(argv) {
  try {
    return parseOptions(argv, false);
  } catch (error) {
    if (!argv.includes("--body"))
      throw error;
    try {
      const alternate = parseOptions(argv, true);
      if (alternate.positionals[0] === "doc" && alternate.positionals[1] === "show")
        return alternate;
    } catch {}
    throw error;
  }
}
var common = "help json bot-crypto key session-id url tower-url app-npub workspace", booleanFlags, commands, noId;
var init_cli_options2 = __esm(() => {
  init_cli_options();
  booleanFlags = new Set("help json bot-crypto no-comments no-storage object public confirm all unassign".split(" "));
  commands = {
    context: "",
    status: "",
    "workspaces list": "",
    "workspace show": "",
    "workspace me": "",
    "scopes list": "",
    "scope show": "",
    "channels list": "scope limit",
    "channel show": "",
    "message show": "",
    "threads list": "channel limit cursor",
    "thread read": "channel limit",
    "thread create": "channel body mentions-json",
    "chat create": "channel body mentions-json",
    "thread rename": "title",
    "chat reply": "channel thread body mentions-json",
    "tasks list": "channel scope cursor limit",
    "task show": "",
    "task create": "channel title body description state priority thread",
    "task patch": "json-file",
    "task move": "destination-channel destination-scope",
    "task state": "state",
    "task comments": "limit cursor all",
    "task comment": "body thread mentions-json",
    "task assign": "agent",
    "docs list": "channel limit cursor",
    "doc create": "channel title body-file",
    "doc show": "body",
    "doc download": "out no-comments no-storage",
    "doc-download": "out no-comments no-storage",
    "doc update": "body-file base-row-version base-version-id base-body-sha256-hex",
    "doc move": "destination-channel destination-scope",
    "doc comments": "limit cursor all",
    "doc reply": "body comment mentions-json",
    "files list": "channel limit cursor",
    "file upload": "channel path content-type",
    "file show": "object",
    "file download": "out",
    "file blossom": "",
    "file publish": "version public",
    "file unpublish": "version",
    "attachment download": "message out",
    "attachment blossom": "message",
    "attachment publish": "message public",
    "attachment unpublish": "message",
    "audio create": "channel file content-type",
    "reactions create": "target emoji",
    "events poll": "since limit",
    "members list": "",
    "workrooms list": "scope channel status limit",
    "workrooms search": "query scope channel limit",
    "workroom show": "limit",
    "workroom events": "limit",
    "workroom event": "type title body target-type target-ref visibility payload-file",
    "workroom links": "limit",
    "workroom link": "link-type target-type target-id external-url label status metadata-file",
    "workroom approval-request": "repo from-branch to-branch commit preview-url validation title summary reviewer-npub metadata-file",
    "workroom production-merge-check": "repo to-branch commit",
    "approvals list": "target-type target-id action status limit",
    "approval show": "",
    "context-tree list": "scope limit",
    "context-tree read": "scope",
    "context-tree path": "scope",
    "context-tree references": "scope limit",
    "context-tree reference": "scope reference",
    "context-tree create": "scope json-file",
    "context-tree update": "scope json-file",
    "context-tree link": "scope json-file",
    "context-tree unlink": "scope reference expected-row-version",
    "context-tree delete-preview": "scope",
    "context-tree confirmed-delete": "scope confirmation-token confirm",
    "context-tree help": ""
  };
  Object.assign(commands, freshAppCommandOptions);
  commands["context-tree delete_preview"] = commands["context-tree delete-preview"];
  commands["context-tree confirmed_delete"] = commands["context-tree confirmed-delete"];
  noId = new Set("context|status|workspaces list|scopes list|channels list|threads list|thread create|chat create|chat reply|tasks list|task create|docs list|doc create|files list|file upload|audio create|reactions create|events poll|members list|workrooms list|workrooms search|approvals list|context-tree list|context-tree create|context-tree help".split("|"));
  noId.add("task list");
});

// src/flightdeck-pg/response-error.ts
var FlightDeckPgResponseError;
var init_response_error = __esm(() => {
  FlightDeckPgResponseError = class FlightDeckPgResponseError extends Error {
    status;
    envelope;
    constructor(status, envelope, label) {
      super(`${label} failed (${status}): ${String(envelope.error ?? "Request failed")}`);
      this.status = status;
      this.envelope = envelope;
    }
  };
});

// src/flightdeck-pg/comment-pages.ts
function validateCommentPage(page) {
  const value = page;
  if (!value || !Array.isArray(value.comments))
    throw new Error("Comment page is missing comments.");
  if (value.next_cursor !== null && (typeof value.next_cursor !== "string" || !value.next_cursor.trim())) {
    throw new Error("Comment page requires an explicit next_cursor string or terminal null.");
  }
  if (value.has_more !== undefined && (typeof value.has_more !== "boolean" || value.has_more !== Boolean(value.next_cursor))) {
    throw new Error("Comment page has_more disagrees with next_cursor.");
  }
}
async function readCommentPages(fetchPage, input = {}) {
  let cursor = input.cursor;
  const cursors = new Set;
  const ids = new Set;
  const comments = [];
  let first;
  for (;; ) {
    if (cursor) {
      if (cursors.has(cursor))
        throw new Error("Comment pagination repeated cursor; refusing incomplete retrieval.");
      cursors.add(cursor);
    }
    const page = await fetchPage(cursor);
    first ??= page;
    validateCommentPage(page);
    for (const comment of page.comments) {
      if (!comment.id || ids.has(comment.id))
        throw new Error("Comment pagination repeated a row; refusing incomplete retrieval.");
      ids.add(comment.id);
      comments.push(comment);
    }
    const partial = Boolean(page.next_cursor);
    if (!input.all || !partial)
      return { ...first, comments, next_cursor: page.next_cursor, has_more: partial, partial: partial || Boolean(input.cursor), complete: !partial && !input.cursor };
    if (!page.comments.length || page.next_cursor === cursor)
      throw new Error("Comment pagination made no progress; refusing incomplete retrieval.");
    cursor = page.next_cursor;
  }
}

// src/agent-chat/mention-signature.ts
function canonicalMentionsSha256(mentions) {
  const seen = new Map;
  for (const entry of Array.isArray(mentions) ? mentions : []) {
    if (!entry || typeof entry !== "object")
      continue;
    const type = String(entry.type ?? "").toLowerCase();
    const npub = String(entry.npub ?? "").toLowerCase();
    if (!type || !npub)
      continue;
    seen.set(`${npub}\x00${type}`, { type, npub });
  }
  const sorted = [...seen.values()].sort((a, b) => a.npub < b.npub ? -1 : a.npub > b.npub ? 1 : a.type < b.type ? -1 : a.type > b.type ? 1 : 0);
  return bytesToHex3(sha2563(new TextEncoder().encode(JSON.stringify(sorted.map(({ type, npub }) => ({ type, npub }))))));
}
function mentionsAddressSelf(mentions, selfNpub) {
  const self = selfNpub.toLowerCase();
  return (Array.isArray(mentions) ? mentions : []).some((entry) => Boolean(entry && typeof entry === "object" && String(entry.type ?? "").toLowerCase() === "agent" && String(entry.npub ?? "").toLowerCase() === self));
}
var init_mention_signature = __esm(() => {
  init_sha256();
  init_utils4();
});

// src/agent-chat/tower-request-context.ts
function resolveTowerRequestConnection(context, stores) {
  let id = context.backendConnectionId;
  if (context.subscriptionId) {
    const subscription = stores.subscription(context.subscriptionId);
    if (!subscription)
      throw new Error("Tower request subscription is missing");
    if (id && id !== subscription.backendConnectionId)
      throw new Error("Tower request connection differs from its subscription");
    id = subscription.backendConnectionId;
  }
  if (!id)
    return null;
  const record = stores.connection(id);
  if (!record)
    throw new Error("Tower request connection is missing");
  return record;
}

// src/agent-chat/tower-transport-config.ts
function validateServiceNpub(value) {
  if (typeof value !== "string")
    throw new Error("Expected Tower service npub is required");
  try {
    const decoded = nip19_exports.decode(value);
    if (decoded.type === "npub" && decoded.data.length === 64 && nip19_exports.npubEncode(decoded.data) === value)
      return value;
  } catch {}
  throw new Error("Expected Tower service npub must be a canonical checksummed npub");
}
function parseTowerFipsEndpoint(value) {
  if (typeof value !== "string")
    throw new Error("Approved FIPS endpoint is required");
  const match = /^http:\/\/(npub1[023456789acdefghjklmnpqrstuvwxyz]{58})\.fips:([1-9][0-9]{0,4})\/?$/.exec(value);
  if (!match || Number(match[2]) > 65535 || Number(match[2]) === 80) {
    throw new Error("FIPS endpoint must be http://<checksummed-node-npub>.fips:<port> (1\u201365535 except 80), without credentials, path, query or fragment");
  }
  const nodeNpub = validateServiceNpub(match[1]);
  return { endpoint: value.replace(/\/$/, ""), nodeNpub, port: Number(match[2]) };
}
function normalizeTowerTransport(value, legacyEndpoint) {
  if (value == null)
    return { mode: "https", httpsEndpoint: legacyEndpoint, fipsEndpoint: null, expectedServiceNpub: null };
  if (typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid Tower transport configuration");
  const input = value;
  if (input.mode !== "https" && input.mode !== "fips")
    throw new Error("Tower transport must be https or fips");
  let httpsEndpoint = null;
  if (input.httpsEndpoint != null) {
    if (typeof input.httpsEndpoint !== "string")
      throw new Error("Invalid HTTPS endpoint");
    const url = new URL(input.httpsEndpoint);
    if (!["http:", "https:"].includes(url.protocol) || url.hostname.endsWith(".fips") || url.username || url.password || url.search || url.hash)
      throw new Error("Invalid HTTPS endpoint");
    httpsEndpoint = input.httpsEndpoint.replace(/\/+$/, "");
  }
  const fipsEndpoint = input.fipsEndpoint == null ? null : parseTowerFipsEndpoint(input.fipsEndpoint).endpoint;
  const expectedServiceNpub = input.expectedServiceNpub == null ? null : validateServiceNpub(input.expectedServiceNpub);
  if (input.mode === "https" && !httpsEndpoint)
    throw new Error("HTTPS selection requires an endpoint");
  if (input.mode === "fips" && (!fipsEndpoint || !expectedServiceNpub))
    throw new Error("FIPS selection requires an approved endpoint and expected Tower service npub");
  return { mode: input.mode, httpsEndpoint, fipsEndpoint, expectedServiceNpub };
}
function effectiveTowerEndpoint(config) {
  const endpoint = config.mode === "fips" ? config.fipsEndpoint : config.httpsEndpoint;
  if (!endpoint)
    throw new Error(`Selected ${config.mode} endpoint is missing`);
  return endpoint;
}
var init_tower_transport_config = __esm(() => {
  init_esm();
});

// node_modules/js-yaml/dist/js-yaml.mjs
function getDefaultExportFromCjs(x) {
  return x && x.__esModule && Object.prototype.hasOwnProperty.call(x, "default") ? x["default"] : x;
}
function requireCommon() {
  if (hasRequiredCommon)
    return common2;
  hasRequiredCommon = 1;
  function isNothing(subject) {
    return typeof subject === "undefined" || subject === null;
  }
  function isObject(subject) {
    return typeof subject === "object" && subject !== null;
  }
  function toArray(sequence) {
    if (Array.isArray(sequence))
      return sequence;
    else if (isNothing(sequence))
      return [];
    return [sequence];
  }
  function extend(target, source) {
    if (source) {
      const sourceKeys = Object.keys(source);
      for (let index = 0, length = sourceKeys.length;index < length; index += 1) {
        const key = sourceKeys[index];
        target[key] = source[key];
      }
    }
    return target;
  }
  function repeat(string, count) {
    let result = "";
    for (let cycle = 0;cycle < count; cycle += 1) {
      result += string;
    }
    return result;
  }
  function isNegativeZero(number) {
    return number === 0 && Number.NEGATIVE_INFINITY === 1 / number;
  }
  common2.isNothing = isNothing;
  common2.isObject = isObject;
  common2.toArray = toArray;
  common2.repeat = repeat;
  common2.isNegativeZero = isNegativeZero;
  common2.extend = extend;
  return common2;
}
function requireException() {
  if (hasRequiredException)
    return exception;
  hasRequiredException = 1;
  function formatError(exception2, compact) {
    let where = "";
    const message = exception2.reason || "(unknown reason)";
    if (!exception2.mark)
      return message;
    if (exception2.mark.name) {
      where += 'in "' + exception2.mark.name + '" ';
    }
    where += "(" + (exception2.mark.line + 1) + ":" + (exception2.mark.column + 1) + ")";
    if (!compact && exception2.mark.snippet) {
      where += `

` + exception2.mark.snippet;
    }
    return message + " " + where;
  }
  function YAMLException2(reason, mark) {
    Error.call(this);
    this.name = "YAMLException";
    this.reason = reason;
    this.mark = mark;
    this.message = formatError(this, false);
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    } else {
      this.stack = new Error().stack || "";
    }
  }
  YAMLException2.prototype = Object.create(Error.prototype);
  YAMLException2.prototype.constructor = YAMLException2;
  YAMLException2.prototype.toString = function toString(compact) {
    return this.name + ": " + formatError(this, compact);
  };
  exception = YAMLException2;
  return exception;
}
function requireSnippet() {
  if (hasRequiredSnippet)
    return snippet;
  hasRequiredSnippet = 1;
  const common2 = requireCommon();
  function getLine(buffer, lineStart, lineEnd, position, maxLineLength) {
    let head = "";
    let tail = "";
    const maxHalfLength = Math.floor(maxLineLength / 2) - 1;
    if (position - lineStart > maxHalfLength) {
      head = " ... ";
      lineStart = position - maxHalfLength + head.length;
    }
    if (lineEnd - position > maxHalfLength) {
      tail = " ...";
      lineEnd = position + maxHalfLength - tail.length;
    }
    return {
      str: head + buffer.slice(lineStart, lineEnd).replace(/\t/g, "\u2192") + tail,
      pos: position - lineStart + head.length
    };
  }
  function padStart(string, max) {
    return common2.repeat(" ", max - string.length) + string;
  }
  function makeSnippet(mark, options) {
    options = Object.create(options || null);
    if (!mark.buffer)
      return null;
    if (!options.maxLength)
      options.maxLength = 79;
    if (typeof options.indent !== "number")
      options.indent = 1;
    if (typeof options.linesBefore !== "number")
      options.linesBefore = 3;
    if (typeof options.linesAfter !== "number")
      options.linesAfter = 2;
    const re = /\r?\n|\r|\0/g;
    const lineStarts = [0];
    const lineEnds = [];
    let match;
    let foundLineNo = -1;
    while (match = re.exec(mark.buffer)) {
      lineEnds.push(match.index);
      lineStarts.push(match.index + match[0].length);
      if (mark.position <= match.index && foundLineNo < 0) {
        foundLineNo = lineStarts.length - 2;
      }
    }
    if (foundLineNo < 0)
      foundLineNo = lineStarts.length - 1;
    let result = "";
    const lineNoLength = Math.min(mark.line + options.linesAfter, lineEnds.length).toString().length;
    const maxLineLength = options.maxLength - (options.indent + lineNoLength + 3);
    for (let i = 1;i <= options.linesBefore; i++) {
      if (foundLineNo - i < 0)
        break;
      const line2 = getLine(mark.buffer, lineStarts[foundLineNo - i], lineEnds[foundLineNo - i], mark.position - (lineStarts[foundLineNo] - lineStarts[foundLineNo - i]), maxLineLength);
      result = common2.repeat(" ", options.indent) + padStart((mark.line - i + 1).toString(), lineNoLength) + " | " + line2.str + `
` + result;
    }
    const line = getLine(mark.buffer, lineStarts[foundLineNo], lineEnds[foundLineNo], mark.position, maxLineLength);
    result += common2.repeat(" ", options.indent) + padStart((mark.line + 1).toString(), lineNoLength) + " | " + line.str + `
`;
    result += common2.repeat("-", options.indent + lineNoLength + 3 + line.pos) + `^
`;
    for (let i = 1;i <= options.linesAfter; i++) {
      if (foundLineNo + i >= lineEnds.length)
        break;
      const line2 = getLine(mark.buffer, lineStarts[foundLineNo + i], lineEnds[foundLineNo + i], mark.position - (lineStarts[foundLineNo] - lineStarts[foundLineNo + i]), maxLineLength);
      result += common2.repeat(" ", options.indent) + padStart((mark.line + i + 1).toString(), lineNoLength) + " | " + line2.str + `
`;
    }
    return result.replace(/\n$/, "");
  }
  snippet = makeSnippet;
  return snippet;
}
function requireType() {
  if (hasRequiredType)
    return type;
  hasRequiredType = 1;
  const YAMLException2 = requireException();
  const TYPE_CONSTRUCTOR_OPTIONS = [
    "kind",
    "multi",
    "resolve",
    "construct",
    "instanceOf",
    "predicate",
    "represent",
    "representName",
    "defaultStyle",
    "styleAliases"
  ];
  const YAML_NODE_KINDS = [
    "scalar",
    "sequence",
    "mapping"
  ];
  function compileStyleAliases(map2) {
    const result = {};
    if (map2 !== null) {
      Object.keys(map2).forEach(function(style) {
        map2[style].forEach(function(alias) {
          result[String(alias)] = style;
        });
      });
    }
    return result;
  }
  function Type2(tag, options) {
    options = options || {};
    Object.keys(options).forEach(function(name) {
      if (TYPE_CONSTRUCTOR_OPTIONS.indexOf(name) === -1) {
        throw new YAMLException2('Unknown option "' + name + '" is met in definition of "' + tag + '" YAML type.');
      }
    });
    this.options = options;
    this.tag = tag;
    this.kind = options["kind"] || null;
    this.resolve = options["resolve"] || function() {
      return true;
    };
    this.construct = options["construct"] || function(data) {
      return data;
    };
    this.instanceOf = options["instanceOf"] || null;
    this.predicate = options["predicate"] || null;
    this.represent = options["represent"] || null;
    this.representName = options["representName"] || null;
    this.defaultStyle = options["defaultStyle"] || null;
    this.multi = options["multi"] || false;
    this.styleAliases = compileStyleAliases(options["styleAliases"] || null);
    if (YAML_NODE_KINDS.indexOf(this.kind) === -1) {
      throw new YAMLException2('Unknown kind "' + this.kind + '" is specified for "' + tag + '" YAML type.');
    }
  }
  type = Type2;
  return type;
}
function requireSchema() {
  if (hasRequiredSchema)
    return schema;
  hasRequiredSchema = 1;
  const YAMLException2 = requireException();
  const Type2 = requireType();
  function compileList(schema2, name) {
    const result = [];
    schema2[name].forEach(function(currentType) {
      let newIndex = result.length;
      result.forEach(function(previousType, previousIndex) {
        if (previousType.tag === currentType.tag && previousType.kind === currentType.kind && previousType.multi === currentType.multi) {
          newIndex = previousIndex;
        }
      });
      result[newIndex] = currentType;
    });
    return result;
  }
  function compileMap() {
    const result = {
      scalar: {},
      sequence: {},
      mapping: {},
      fallback: {},
      multi: {
        scalar: [],
        sequence: [],
        mapping: [],
        fallback: []
      }
    };
    function collectType(type2) {
      if (type2.multi) {
        result.multi[type2.kind].push(type2);
        result.multi["fallback"].push(type2);
      } else {
        result[type2.kind][type2.tag] = result["fallback"][type2.tag] = type2;
      }
    }
    for (let index = 0, length = arguments.length;index < length; index += 1) {
      arguments[index].forEach(collectType);
    }
    return result;
  }
  function Schema2(definition) {
    return this.extend(definition);
  }
  Schema2.prototype.extend = function extend(definition) {
    let implicit = [];
    let explicit = [];
    if (definition instanceof Type2) {
      explicit.push(definition);
    } else if (Array.isArray(definition)) {
      explicit = explicit.concat(definition);
    } else if (definition && (Array.isArray(definition.implicit) || Array.isArray(definition.explicit))) {
      if (definition.implicit)
        implicit = implicit.concat(definition.implicit);
      if (definition.explicit)
        explicit = explicit.concat(definition.explicit);
    } else {
      throw new YAMLException2("Schema.extend argument should be a Type, [ Type ], or a schema definition ({ implicit: [...], explicit: [...] })");
    }
    implicit.forEach(function(type2) {
      if (!(type2 instanceof Type2)) {
        throw new YAMLException2("Specified list of YAML types (or a single Type object) contains a non-Type object.");
      }
      if (type2.loadKind && type2.loadKind !== "scalar") {
        throw new YAMLException2("There is a non-scalar type in the implicit list of a schema. Implicit resolving of such types is not supported.");
      }
      if (type2.multi) {
        throw new YAMLException2("There is a multi type in the implicit list of a schema. Multi tags can only be listed as explicit.");
      }
    });
    explicit.forEach(function(type2) {
      if (!(type2 instanceof Type2)) {
        throw new YAMLException2("Specified list of YAML types (or a single Type object) contains a non-Type object.");
      }
    });
    const result = Object.create(Schema2.prototype);
    result.implicit = (this.implicit || []).concat(implicit);
    result.explicit = (this.explicit || []).concat(explicit);
    result.compiledImplicit = compileList(result, "implicit");
    result.compiledExplicit = compileList(result, "explicit");
    result.compiledTypeMap = compileMap(result.compiledImplicit, result.compiledExplicit);
    return result;
  };
  schema = Schema2;
  return schema;
}
function requireStr() {
  if (hasRequiredStr)
    return str;
  hasRequiredStr = 1;
  const Type2 = requireType();
  str = new Type2("tag:yaml.org,2002:str", {
    kind: "scalar",
    construct: function(data) {
      return data !== null ? data : "";
    }
  });
  return str;
}
function requireSeq() {
  if (hasRequiredSeq)
    return seq;
  hasRequiredSeq = 1;
  const Type2 = requireType();
  seq = new Type2("tag:yaml.org,2002:seq", {
    kind: "sequence",
    construct: function(data) {
      return data !== null ? data : [];
    }
  });
  return seq;
}
function requireMap() {
  if (hasRequiredMap)
    return map;
  hasRequiredMap = 1;
  const Type2 = requireType();
  map = new Type2("tag:yaml.org,2002:map", {
    kind: "mapping",
    construct: function(data) {
      return data !== null ? data : {};
    }
  });
  return map;
}
function requireFailsafe() {
  if (hasRequiredFailsafe)
    return failsafe;
  hasRequiredFailsafe = 1;
  const Schema2 = requireSchema();
  failsafe = new Schema2({
    explicit: [
      requireStr(),
      requireSeq(),
      requireMap()
    ]
  });
  return failsafe;
}
function require_null() {
  if (hasRequired_null)
    return _null;
  hasRequired_null = 1;
  const Type2 = requireType();
  function resolveYamlNull(data) {
    if (data === null)
      return true;
    const max = data.length;
    return max === 1 && data === "~" || max === 4 && (data === "null" || data === "Null" || data === "NULL");
  }
  function constructYamlNull() {
    return null;
  }
  function isNull(object) {
    return object === null;
  }
  _null = new Type2("tag:yaml.org,2002:null", {
    kind: "scalar",
    resolve: resolveYamlNull,
    construct: constructYamlNull,
    predicate: isNull,
    represent: {
      canonical: function() {
        return "~";
      },
      lowercase: function() {
        return "null";
      },
      uppercase: function() {
        return "NULL";
      },
      camelcase: function() {
        return "Null";
      },
      empty: function() {
        return "";
      }
    },
    defaultStyle: "lowercase"
  });
  return _null;
}
function requireBool() {
  if (hasRequiredBool)
    return bool;
  hasRequiredBool = 1;
  const Type2 = requireType();
  function resolveYamlBoolean(data) {
    if (data === null)
      return false;
    const max = data.length;
    return max === 4 && (data === "true" || data === "True" || data === "TRUE") || max === 5 && (data === "false" || data === "False" || data === "FALSE");
  }
  function constructYamlBoolean(data) {
    return data === "true" || data === "True" || data === "TRUE";
  }
  function isBoolean(object) {
    return Object.prototype.toString.call(object) === "[object Boolean]";
  }
  bool = new Type2("tag:yaml.org,2002:bool", {
    kind: "scalar",
    resolve: resolveYamlBoolean,
    construct: constructYamlBoolean,
    predicate: isBoolean,
    represent: {
      lowercase: function(object) {
        return object ? "true" : "false";
      },
      uppercase: function(object) {
        return object ? "TRUE" : "FALSE";
      },
      camelcase: function(object) {
        return object ? "True" : "False";
      }
    },
    defaultStyle: "lowercase"
  });
  return bool;
}
function requireInt() {
  if (hasRequiredInt)
    return int;
  hasRequiredInt = 1;
  const common2 = requireCommon();
  const Type2 = requireType();
  function isHexCode(c) {
    return c >= 48 && c <= 57 || c >= 65 && c <= 70 || c >= 97 && c <= 102;
  }
  function isOctCode(c) {
    return c >= 48 && c <= 55;
  }
  function isDecCode(c) {
    return c >= 48 && c <= 57;
  }
  function resolveYamlInteger(data) {
    if (data === null)
      return false;
    const max = data.length;
    let index = 0;
    let hasDigits = false;
    if (!max)
      return false;
    let ch = data[index];
    if (ch === "-" || ch === "+") {
      ch = data[++index];
    }
    if (ch === "0") {
      if (index + 1 === max)
        return true;
      ch = data[++index];
      if (ch === "b") {
        index++;
        for (;index < max; index++) {
          ch = data[index];
          if (ch !== "0" && ch !== "1")
            return false;
          hasDigits = true;
        }
        return hasDigits && isFinite(parseYamlInteger(data));
      }
      if (ch === "x") {
        index++;
        for (;index < max; index++) {
          if (!isHexCode(data.charCodeAt(index)))
            return false;
          hasDigits = true;
        }
        return hasDigits && isFinite(parseYamlInteger(data));
      }
      if (ch === "o") {
        index++;
        for (;index < max; index++) {
          if (!isOctCode(data.charCodeAt(index)))
            return false;
          hasDigits = true;
        }
        return hasDigits && isFinite(parseYamlInteger(data));
      }
    }
    for (;index < max; index++) {
      if (!isDecCode(data.charCodeAt(index))) {
        return false;
      }
      hasDigits = true;
    }
    if (!hasDigits)
      return false;
    return isFinite(parseYamlInteger(data));
  }
  function parseYamlInteger(data) {
    let value = data;
    let sign = 1;
    let ch = value[0];
    if (ch === "-" || ch === "+") {
      if (ch === "-")
        sign = -1;
      value = value.slice(1);
      ch = value[0];
    }
    if (value === "0")
      return 0;
    if (ch === "0") {
      if (value[1] === "b")
        return sign * parseInt(value.slice(2), 2);
      if (value[1] === "x")
        return sign * parseInt(value.slice(2), 16);
      if (value[1] === "o")
        return sign * parseInt(value.slice(2), 8);
    }
    return sign * parseInt(value, 10);
  }
  function constructYamlInteger(data) {
    return parseYamlInteger(data);
  }
  function isInteger(object) {
    return Object.prototype.toString.call(object) === "[object Number]" && (object % 1 === 0 && !common2.isNegativeZero(object));
  }
  int = new Type2("tag:yaml.org,2002:int", {
    kind: "scalar",
    resolve: resolveYamlInteger,
    construct: constructYamlInteger,
    predicate: isInteger,
    represent: {
      binary: function(obj) {
        return obj >= 0 ? "0b" + obj.toString(2) : "-0b" + obj.toString(2).slice(1);
      },
      octal: function(obj) {
        return obj >= 0 ? "0o" + obj.toString(8) : "-0o" + obj.toString(8).slice(1);
      },
      decimal: function(obj) {
        return obj.toString(10);
      },
      hexadecimal: function(obj) {
        return obj >= 0 ? "0x" + obj.toString(16).toUpperCase() : "-0x" + obj.toString(16).toUpperCase().slice(1);
      }
    },
    defaultStyle: "decimal",
    styleAliases: {
      binary: [2, "bin"],
      octal: [8, "oct"],
      decimal: [10, "dec"],
      hexadecimal: [16, "hex"]
    }
  });
  return int;
}
function requireFloat() {
  if (hasRequiredFloat)
    return float;
  hasRequiredFloat = 1;
  const common2 = requireCommon();
  const Type2 = requireType();
  const YAML_FLOAT_PATTERN = new RegExp("^(?:[-+]?(?:[0-9]+)(?:\\.[0-9]*)?(?:[eE][-+]?[0-9]+)?|\\.[0-9]+(?:[eE][-+]?[0-9]+)?|[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");
  const YAML_FLOAT_SPECIAL_PATTERN = new RegExp("^(?:[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");
  function resolveYamlFloat(data) {
    if (data === null)
      return false;
    if (!YAML_FLOAT_PATTERN.test(data)) {
      return false;
    }
    if (isFinite(parseFloat(data, 10))) {
      return true;
    }
    return YAML_FLOAT_SPECIAL_PATTERN.test(data);
  }
  function constructYamlFloat(data) {
    let value = data.toLowerCase();
    const sign = value[0] === "-" ? -1 : 1;
    if ("+-".indexOf(value[0]) >= 0) {
      value = value.slice(1);
    }
    if (value === ".inf") {
      return sign === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    } else if (value === ".nan") {
      return NaN;
    }
    return sign * parseFloat(value, 10);
  }
  const SCIENTIFIC_WITHOUT_DOT = /^[-+]?[0-9]+e/;
  function representYamlFloat(object, style) {
    if (isNaN(object)) {
      switch (style) {
        case "lowercase":
          return ".nan";
        case "uppercase":
          return ".NAN";
        case "camelcase":
          return ".NaN";
      }
    } else if (Number.POSITIVE_INFINITY === object) {
      switch (style) {
        case "lowercase":
          return ".inf";
        case "uppercase":
          return ".INF";
        case "camelcase":
          return ".Inf";
      }
    } else if (Number.NEGATIVE_INFINITY === object) {
      switch (style) {
        case "lowercase":
          return "-.inf";
        case "uppercase":
          return "-.INF";
        case "camelcase":
          return "-.Inf";
      }
    } else if (common2.isNegativeZero(object)) {
      return "-0.0";
    }
    const res = object.toString(10);
    return SCIENTIFIC_WITHOUT_DOT.test(res) ? res.replace("e", ".e") : res;
  }
  function isFloat(object) {
    return Object.prototype.toString.call(object) === "[object Number]" && (object % 1 !== 0 || common2.isNegativeZero(object));
  }
  float = new Type2("tag:yaml.org,2002:float", {
    kind: "scalar",
    resolve: resolveYamlFloat,
    construct: constructYamlFloat,
    predicate: isFloat,
    represent: representYamlFloat,
    defaultStyle: "lowercase"
  });
  return float;
}
function requireJson() {
  if (hasRequiredJson)
    return json;
  hasRequiredJson = 1;
  json = requireFailsafe().extend({
    implicit: [
      require_null(),
      requireBool(),
      requireInt(),
      requireFloat()
    ]
  });
  return json;
}
function requireCore() {
  if (hasRequiredCore)
    return core;
  hasRequiredCore = 1;
  core = requireJson();
  return core;
}
function requireTimestamp() {
  if (hasRequiredTimestamp)
    return timestamp;
  hasRequiredTimestamp = 1;
  const Type2 = requireType();
  const YAML_DATE_REGEXP = new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9])-([0-9][0-9])$");
  const YAML_TIMESTAMP_REGEXP = new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9]?)-([0-9][0-9]?)(?:[Tt]|[ \\t]+)([0-9][0-9]?):([0-9][0-9]):([0-9][0-9])(?:\\.([0-9]*))?(?:[ \\t]*(Z|([-+])([0-9][0-9]?)(?::([0-9][0-9]))?))?$");
  function resolveYamlTimestamp(data) {
    if (data === null)
      return false;
    if (YAML_DATE_REGEXP.exec(data) !== null)
      return true;
    if (YAML_TIMESTAMP_REGEXP.exec(data) !== null)
      return true;
    return false;
  }
  function constructYamlTimestamp(data) {
    let fraction = 0;
    let delta = null;
    let match = YAML_DATE_REGEXP.exec(data);
    if (match === null)
      match = YAML_TIMESTAMP_REGEXP.exec(data);
    if (match === null)
      throw new Error("Date resolve error");
    const year = +match[1];
    const month = +match[2] - 1;
    const day = +match[3];
    if (!match[4]) {
      return new Date(Date.UTC(year, month, day));
    }
    const hour = +match[4];
    const minute = +match[5];
    const second = +match[6];
    if (match[7]) {
      fraction = match[7].slice(0, 3);
      while (fraction.length < 3) {
        fraction += "0";
      }
      fraction = +fraction;
    }
    if (match[9]) {
      const tzHour = +match[10];
      const tzMinute = +(match[11] || 0);
      delta = (tzHour * 60 + tzMinute) * 60000;
      if (match[9] === "-")
        delta = -delta;
    }
    const date = new Date(Date.UTC(year, month, day, hour, minute, second, fraction));
    if (delta)
      date.setTime(date.getTime() - delta);
    return date;
  }
  function representYamlTimestamp(object) {
    return object.toISOString();
  }
  timestamp = new Type2("tag:yaml.org,2002:timestamp", {
    kind: "scalar",
    resolve: resolveYamlTimestamp,
    construct: constructYamlTimestamp,
    instanceOf: Date,
    represent: representYamlTimestamp
  });
  return timestamp;
}
function requireMerge() {
  if (hasRequiredMerge)
    return merge;
  hasRequiredMerge = 1;
  const Type2 = requireType();
  function resolveYamlMerge(data) {
    return data === "<<" || data === null;
  }
  merge = new Type2("tag:yaml.org,2002:merge", {
    kind: "scalar",
    resolve: resolveYamlMerge
  });
  return merge;
}
function requireBinary() {
  if (hasRequiredBinary)
    return binary;
  hasRequiredBinary = 1;
  const Type2 = requireType();
  const BASE64_MAP = `ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=
\r`;
  function resolveYamlBinary(data) {
    if (data === null)
      return false;
    let bitlen = 0;
    const max = data.length;
    const map2 = BASE64_MAP;
    for (let idx = 0;idx < max; idx++) {
      const code = map2.indexOf(data.charAt(idx));
      if (code > 64)
        continue;
      if (code < 0)
        return false;
      bitlen += 6;
    }
    return bitlen % 8 === 0;
  }
  function constructYamlBinary(data) {
    const input = data.replace(/[\r\n=]/g, "");
    const max = input.length;
    const map2 = BASE64_MAP;
    let bits = 0;
    const result = [];
    for (let idx = 0;idx < max; idx++) {
      if (idx % 4 === 0 && idx) {
        result.push(bits >> 16 & 255);
        result.push(bits >> 8 & 255);
        result.push(bits & 255);
      }
      bits = bits << 6 | map2.indexOf(input.charAt(idx));
    }
    const tailbits = max % 4 * 6;
    if (tailbits === 0) {
      result.push(bits >> 16 & 255);
      result.push(bits >> 8 & 255);
      result.push(bits & 255);
    } else if (tailbits === 18) {
      result.push(bits >> 10 & 255);
      result.push(bits >> 2 & 255);
    } else if (tailbits === 12) {
      result.push(bits >> 4 & 255);
    }
    return new Uint8Array(result);
  }
  function representYamlBinary(object) {
    let result = "";
    let bits = 0;
    const max = object.length;
    const map2 = BASE64_MAP;
    for (let idx = 0;idx < max; idx++) {
      if (idx % 3 === 0 && idx) {
        result += map2[bits >> 18 & 63];
        result += map2[bits >> 12 & 63];
        result += map2[bits >> 6 & 63];
        result += map2[bits & 63];
      }
      bits = (bits << 8) + object[idx];
    }
    const tail = max % 3;
    if (tail === 0) {
      result += map2[bits >> 18 & 63];
      result += map2[bits >> 12 & 63];
      result += map2[bits >> 6 & 63];
      result += map2[bits & 63];
    } else if (tail === 2) {
      result += map2[bits >> 10 & 63];
      result += map2[bits >> 4 & 63];
      result += map2[bits << 2 & 63];
      result += map2[64];
    } else if (tail === 1) {
      result += map2[bits >> 2 & 63];
      result += map2[bits << 4 & 63];
      result += map2[64];
      result += map2[64];
    }
    return result;
  }
  function isBinary(obj) {
    return Object.prototype.toString.call(obj) === "[object Uint8Array]";
  }
  binary = new Type2("tag:yaml.org,2002:binary", {
    kind: "scalar",
    resolve: resolveYamlBinary,
    construct: constructYamlBinary,
    predicate: isBinary,
    represent: representYamlBinary
  });
  return binary;
}
function requireOmap() {
  if (hasRequiredOmap)
    return omap;
  hasRequiredOmap = 1;
  const Type2 = requireType();
  const _hasOwnProperty = Object.prototype.hasOwnProperty;
  const _toString = Object.prototype.toString;
  function resolveYamlOmap(data) {
    if (data === null)
      return true;
    const objectKeys = {};
    const object = data;
    for (let index = 0, length = object.length;index < length; index += 1) {
      const pair = object[index];
      let pairHasKey = false;
      if (_toString.call(pair) !== "[object Object]")
        return false;
      let pairKey;
      for (pairKey in pair) {
        if (_hasOwnProperty.call(pair, pairKey)) {
          if (!pairHasKey)
            pairHasKey = true;
          else
            return false;
        }
      }
      if (!pairHasKey)
        return false;
      if (_hasOwnProperty.call(objectKeys, pairKey))
        return false;
      Object.defineProperty(objectKeys, pairKey, { value: true });
    }
    return true;
  }
  function constructYamlOmap(data) {
    return data !== null ? data : [];
  }
  omap = new Type2("tag:yaml.org,2002:omap", {
    kind: "sequence",
    resolve: resolveYamlOmap,
    construct: constructYamlOmap
  });
  return omap;
}
function requirePairs() {
  if (hasRequiredPairs)
    return pairs;
  hasRequiredPairs = 1;
  const Type2 = requireType();
  const _toString = Object.prototype.toString;
  function resolveYamlPairs(data) {
    if (data === null)
      return true;
    const object = data;
    const result = new Array(object.length);
    for (let index = 0, length = object.length;index < length; index += 1) {
      const pair = object[index];
      if (_toString.call(pair) !== "[object Object]")
        return false;
      const keys = Object.keys(pair);
      if (keys.length !== 1)
        return false;
      result[index] = [keys[0], pair[keys[0]]];
    }
    return true;
  }
  function constructYamlPairs(data) {
    if (data === null)
      return [];
    const object = data;
    const result = new Array(object.length);
    for (let index = 0, length = object.length;index < length; index += 1) {
      const pair = object[index];
      const keys = Object.keys(pair);
      result[index] = [keys[0], pair[keys[0]]];
    }
    return result;
  }
  pairs = new Type2("tag:yaml.org,2002:pairs", {
    kind: "sequence",
    resolve: resolveYamlPairs,
    construct: constructYamlPairs
  });
  return pairs;
}
function requireSet() {
  if (hasRequiredSet)
    return set;
  hasRequiredSet = 1;
  const Type2 = requireType();
  const _hasOwnProperty = Object.prototype.hasOwnProperty;
  function resolveYamlSet(data) {
    if (data === null)
      return true;
    const object = data;
    for (const key in object) {
      if (_hasOwnProperty.call(object, key)) {
        if (object[key] !== null)
          return false;
      }
    }
    return true;
  }
  function constructYamlSet(data) {
    return data !== null ? data : {};
  }
  set = new Type2("tag:yaml.org,2002:set", {
    kind: "mapping",
    resolve: resolveYamlSet,
    construct: constructYamlSet
  });
  return set;
}
function require_default() {
  if (hasRequired_default)
    return _default;
  hasRequired_default = 1;
  _default = requireCore().extend({
    implicit: [
      requireTimestamp(),
      requireMerge()
    ],
    explicit: [
      requireBinary(),
      requireOmap(),
      requirePairs(),
      requireSet()
    ]
  });
  return _default;
}
function requireLoader() {
  if (hasRequiredLoader)
    return loader;
  hasRequiredLoader = 1;
  const common2 = requireCommon();
  const YAMLException2 = requireException();
  const makeSnippet = requireSnippet();
  const DEFAULT_SCHEMA2 = require_default();
  const _hasOwnProperty = Object.prototype.hasOwnProperty;
  const CONTEXT_FLOW_IN = 1;
  const CONTEXT_FLOW_OUT = 2;
  const CONTEXT_BLOCK_IN = 3;
  const CONTEXT_BLOCK_OUT = 4;
  const CHOMPING_CLIP = 1;
  const CHOMPING_STRIP = 2;
  const CHOMPING_KEEP = 3;
  const PATTERN_NON_PRINTABLE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
  const PATTERN_NON_ASCII_LINE_BREAKS = /[\x85\u2028\u2029]/;
  const PATTERN_FLOW_INDICATORS = /[,\[\]{}]/;
  const PATTERN_TAG_HANDLE = /^(?:!|!!|![0-9A-Za-z-]+!)$/;
  const PATTERN_TAG_URI = /^(?:!|[^,\[\]{}])(?:%[0-9a-f]{2}|[0-9a-z\-#;/?:@&=+$,_.!~*'()\[\]])*$/i;
  function _class(obj) {
    return Object.prototype.toString.call(obj);
  }
  function isEol(c) {
    return c === 10 || c === 13;
  }
  function isWhiteSpace(c) {
    return c === 9 || c === 32;
  }
  function isWsOrEol(c) {
    return c === 9 || c === 32 || c === 10 || c === 13;
  }
  function isFlowIndicator(c) {
    return c === 44 || c === 91 || c === 93 || c === 123 || c === 125;
  }
  function fromHexCode(c) {
    if (c >= 48 && c <= 57) {
      return c - 48;
    }
    const lc = c | 32;
    if (lc >= 97 && lc <= 102) {
      return lc - 97 + 10;
    }
    return -1;
  }
  function escapedHexLen(c) {
    if (c === 120) {
      return 2;
    }
    if (c === 117) {
      return 4;
    }
    if (c === 85) {
      return 8;
    }
    return 0;
  }
  function fromDecimalCode(c) {
    if (c >= 48 && c <= 57) {
      return c - 48;
    }
    return -1;
  }
  function simpleEscapeSequence(c) {
    switch (c) {
      case 48:
        return "\x00";
      case 97:
        return "\x07";
      case 98:
        return "\b";
      case 116:
        return "\t";
      case 9:
        return "\t";
      case 110:
        return `
`;
      case 118:
        return "\v";
      case 102:
        return "\f";
      case 114:
        return "\r";
      case 101:
        return "\x1B";
      case 32:
        return " ";
      case 34:
        return '"';
      case 47:
        return "/";
      case 92:
        return "\\";
      case 78:
        return "\x85";
      case 95:
        return "\xA0";
      case 76:
        return "\u2028";
      case 80:
        return "\u2029";
      default:
        return "";
    }
  }
  function charFromCodepoint(c) {
    if (c <= 65535) {
      return String.fromCharCode(c);
    }
    return String.fromCharCode((c - 65536 >> 10) + 55296, (c - 65536 & 1023) + 56320);
  }
  function setProperty(object, key, value) {
    if (key === "__proto__") {
      Object.defineProperty(object, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value
      });
    } else {
      object[key] = value;
    }
  }
  const simpleEscapeCheck = new Array(256);
  const simpleEscapeMap = new Array(256);
  for (let i = 0;i < 256; i++) {
    simpleEscapeCheck[i] = simpleEscapeSequence(i) ? 1 : 0;
    simpleEscapeMap[i] = simpleEscapeSequence(i);
  }
  function State(input, options) {
    this.input = input;
    this.filename = options["filename"] || null;
    this.schema = options["schema"] || DEFAULT_SCHEMA2;
    this.onWarning = options["onWarning"] || null;
    this.legacy = options["legacy"] || false;
    this.json = options["json"] || false;
    this.listener = options["listener"] || null;
    this.maxDepth = typeof options["maxDepth"] === "number" ? options["maxDepth"] : 100;
    this.maxTotalMergeKeys = typeof options["maxTotalMergeKeys"] === "number" ? options["maxTotalMergeKeys"] : 1e4;
    this.implicitTypes = this.schema.compiledImplicit;
    this.typeMap = this.schema.compiledTypeMap;
    this.length = input.length;
    this.position = 0;
    this.line = 0;
    this.lineStart = 0;
    this.lineIndent = 0;
    this.depth = 0;
    this.totalMergeKeys = 0;
    this.firstTabInLine = -1;
    this.documents = [];
    this.anchorMapTransactions = [];
  }
  function generateError(state, message) {
    const mark = {
      name: state.filename,
      buffer: state.input.slice(0, -1),
      position: state.position,
      line: state.line,
      column: state.position - state.lineStart
    };
    mark.snippet = makeSnippet(mark);
    return new YAMLException2(message, mark);
  }
  function throwError(state, message) {
    throw generateError(state, message);
  }
  function throwWarning(state, message) {
    if (state.onWarning) {
      state.onWarning.call(null, generateError(state, message));
    }
  }
  function storeAnchor(state, name, value) {
    const transactions = state.anchorMapTransactions;
    if (transactions.length !== 0) {
      const transaction = transactions[transactions.length - 1];
      if (!_hasOwnProperty.call(transaction, name)) {
        transaction[name] = {
          existed: _hasOwnProperty.call(state.anchorMap, name),
          value: state.anchorMap[name]
        };
      }
    }
    state.anchorMap[name] = value;
  }
  function beginAnchorTransaction(state) {
    state.anchorMapTransactions.push(/* @__PURE__ */ Object.create(null));
  }
  function commitAnchorTransaction(state) {
    const transaction = state.anchorMapTransactions.pop();
    const transactions = state.anchorMapTransactions;
    if (transactions.length === 0)
      return;
    const parent = transactions[transactions.length - 1];
    const names = Object.keys(transaction);
    for (let index = 0, length = names.length;index < length; index += 1) {
      const name = names[index];
      if (!_hasOwnProperty.call(parent, name)) {
        parent[name] = transaction[name];
      }
    }
  }
  function rollbackAnchorTransaction(state) {
    const transaction = state.anchorMapTransactions.pop();
    const names = Object.keys(transaction);
    for (let index = names.length - 1;index >= 0; index -= 1) {
      const entry = transaction[names[index]];
      if (entry.existed) {
        state.anchorMap[names[index]] = entry.value;
      } else {
        delete state.anchorMap[names[index]];
      }
    }
  }
  function snapshotState(state) {
    return {
      position: state.position,
      line: state.line,
      lineStart: state.lineStart,
      lineIndent: state.lineIndent,
      firstTabInLine: state.firstTabInLine,
      tag: state.tag,
      anchor: state.anchor,
      kind: state.kind,
      result: state.result
    };
  }
  function restoreState(state, snapshot) {
    state.position = snapshot.position;
    state.line = snapshot.line;
    state.lineStart = snapshot.lineStart;
    state.lineIndent = snapshot.lineIndent;
    state.firstTabInLine = snapshot.firstTabInLine;
    state.tag = snapshot.tag;
    state.anchor = snapshot.anchor;
    state.kind = snapshot.kind;
    state.result = snapshot.result;
  }
  const directiveHandlers = {
    YAML: function handleYamlDirective(state, name, args) {
      if (state.version !== null) {
        throwError(state, "duplication of %YAML directive");
      }
      if (args.length !== 1) {
        throwError(state, "YAML directive accepts exactly one argument");
      }
      const match = /^([0-9]+)\.([0-9]+)$/.exec(args[0]);
      if (match === null) {
        throwError(state, "ill-formed argument of the YAML directive");
      }
      const major = parseInt(match[1], 10);
      const minor = parseInt(match[2], 10);
      if (major !== 1) {
        throwError(state, "unacceptable YAML version of the document");
      }
      state.version = args[0];
      state.checkLineBreaks = minor < 2;
      if (minor !== 1 && minor !== 2) {
        throwWarning(state, "unsupported YAML version of the document");
      }
    },
    TAG: function handleTagDirective(state, name, args) {
      let prefix;
      if (args.length !== 2) {
        throwError(state, "TAG directive accepts exactly two arguments");
      }
      const handle = args[0];
      prefix = args[1];
      if (!PATTERN_TAG_HANDLE.test(handle)) {
        throwError(state, "ill-formed tag handle (first argument) of the TAG directive");
      }
      if (_hasOwnProperty.call(state.tagMap, handle)) {
        throwError(state, 'there is a previously declared suffix for "' + handle + '" tag handle');
      }
      if (!PATTERN_TAG_URI.test(prefix)) {
        throwError(state, "ill-formed tag prefix (second argument) of the TAG directive");
      }
      try {
        prefix = decodeURIComponent(prefix);
      } catch (err) {
        throwError(state, "tag prefix is malformed: " + prefix);
      }
      state.tagMap[handle] = prefix;
    }
  };
  function captureSegment(state, start, end, checkJson) {
    if (start < end) {
      const _result = state.input.slice(start, end);
      if (checkJson) {
        for (let _position = 0, _length = _result.length;_position < _length; _position += 1) {
          const _character = _result.charCodeAt(_position);
          if (!(_character === 9 || _character >= 32 && _character <= 1114111)) {
            throwError(state, "expected valid JSON character");
          }
        }
      } else if (PATTERN_NON_PRINTABLE.test(_result)) {
        throwError(state, "the stream contains non-printable characters");
      }
      state.result += _result;
    }
  }
  function chargeMergeWork(state) {
    state.totalMergeKeys++;
    if (state.maxTotalMergeKeys !== -1 && state.totalMergeKeys > state.maxTotalMergeKeys) {
      throwError(state, "merge keys exceeded maxTotalMergeKeys (" + state.maxTotalMergeKeys + ")");
    }
  }
  function mergeMappings(state, destination, source, overridableKeys) {
    if (!common2.isObject(source)) {
      throwError(state, "cannot merge mappings; the provided source object is unacceptable");
    }
    chargeMergeWork(state);
    const sourceKeys = Object.keys(source);
    for (let index = 0, quantity = sourceKeys.length;index < quantity; index += 1) {
      const key = sourceKeys[index];
      chargeMergeWork(state);
      if (!_hasOwnProperty.call(destination, key)) {
        setProperty(destination, key, source[key]);
        overridableKeys[key] = true;
      }
    }
  }
  function storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, startLine, startLineStart, startPos) {
    if (Array.isArray(keyNode)) {
      keyNode = Array.prototype.slice.call(keyNode);
      for (let index = 0, quantity = keyNode.length;index < quantity; index += 1) {
        if (Array.isArray(keyNode[index])) {
          throwError(state, "nested arrays are not supported inside keys");
        }
        if (typeof keyNode === "object" && _class(keyNode[index]) === "[object Object]") {
          keyNode[index] = "[object Object]";
        }
      }
    }
    if (typeof keyNode === "object" && _class(keyNode) === "[object Object]") {
      keyNode = "[object Object]";
    }
    keyNode = String(keyNode);
    if (_result === null) {
      _result = {};
    }
    if (keyTag === "tag:yaml.org,2002:merge") {
      if (Array.isArray(valueNode)) {
        if (valueNode.length > 100) {
          throwError(state, "abnormal merge sequence size");
        }
        for (let index = 0, quantity = valueNode.length;index < quantity; index += 1) {
          mergeMappings(state, _result, valueNode[index], overridableKeys);
        }
      } else {
        mergeMappings(state, _result, valueNode, overridableKeys);
      }
    } else {
      if (!state.json && !_hasOwnProperty.call(overridableKeys, keyNode) && _hasOwnProperty.call(_result, keyNode)) {
        state.line = startLine || state.line;
        state.lineStart = startLineStart || state.lineStart;
        state.position = startPos || state.position;
        throwError(state, "duplicated mapping key");
      }
      setProperty(_result, keyNode, valueNode);
      delete overridableKeys[keyNode];
    }
    return _result;
  }
  function readLineBreak(state) {
    const ch = state.input.charCodeAt(state.position);
    if (ch === 10) {
      state.position++;
    } else if (ch === 13) {
      state.position++;
      if (state.input.charCodeAt(state.position) === 10) {
        state.position++;
      }
    } else {
      throwError(state, "a line break is expected");
    }
    state.line += 1;
    state.lineStart = state.position;
    state.firstTabInLine = -1;
  }
  function skipSeparationSpace(state, allowComments, checkIndent) {
    let lineBreaks = 0;
    let ch = state.input.charCodeAt(state.position);
    while (ch !== 0) {
      while (isWhiteSpace(ch)) {
        if (ch === 9 && state.firstTabInLine === -1) {
          state.firstTabInLine = state.position;
        }
        ch = state.input.charCodeAt(++state.position);
      }
      if (allowComments && ch === 35) {
        do {
          ch = state.input.charCodeAt(++state.position);
        } while (ch !== 10 && ch !== 13 && ch !== 0);
      }
      if (isEol(ch)) {
        readLineBreak(state);
        ch = state.input.charCodeAt(state.position);
        lineBreaks++;
        state.lineIndent = 0;
        while (ch === 32) {
          state.lineIndent++;
          ch = state.input.charCodeAt(++state.position);
        }
      } else {
        break;
      }
    }
    if (checkIndent !== -1 && lineBreaks !== 0 && state.lineIndent < checkIndent) {
      throwWarning(state, "deficient indentation");
    }
    return lineBreaks;
  }
  function testDocumentSeparator(state) {
    let _position = state.position;
    let ch = state.input.charCodeAt(_position);
    if ((ch === 45 || ch === 46) && ch === state.input.charCodeAt(_position + 1) && ch === state.input.charCodeAt(_position + 2)) {
      _position += 3;
      ch = state.input.charCodeAt(_position);
      if (ch === 0 || isWsOrEol(ch)) {
        return true;
      }
    }
    return false;
  }
  function writeFoldedLines(state, count) {
    if (count === 1) {
      state.result += " ";
    } else if (count > 1) {
      state.result += common2.repeat(`
`, count - 1);
    }
  }
  function readPlainScalar(state, nodeIndent, withinFlowCollection) {
    let captureStart;
    let captureEnd;
    let hasPendingContent;
    let _line;
    let _lineStart;
    let _lineIndent;
    const _kind = state.kind;
    const _result = state.result;
    let ch = state.input.charCodeAt(state.position);
    if (isWsOrEol(ch) || isFlowIndicator(ch) || ch === 35 || ch === 38 || ch === 42 || ch === 33 || ch === 124 || ch === 62 || ch === 39 || ch === 34 || ch === 37 || ch === 64 || ch === 96) {
      return false;
    }
    if (ch === 63 || ch === 45) {
      const following = state.input.charCodeAt(state.position + 1);
      if (isWsOrEol(following) || withinFlowCollection && isFlowIndicator(following)) {
        return false;
      }
    }
    state.kind = "scalar";
    state.result = "";
    captureStart = captureEnd = state.position;
    hasPendingContent = false;
    while (ch !== 0) {
      if (ch === 58) {
        const following = state.input.charCodeAt(state.position + 1);
        if (isWsOrEol(following) || withinFlowCollection && isFlowIndicator(following)) {
          break;
        }
      } else if (ch === 35) {
        const preceding = state.input.charCodeAt(state.position - 1);
        if (isWsOrEol(preceding)) {
          break;
        }
      } else if (state.position === state.lineStart && testDocumentSeparator(state) || withinFlowCollection && isFlowIndicator(ch)) {
        break;
      } else if (isEol(ch)) {
        _line = state.line;
        _lineStart = state.lineStart;
        _lineIndent = state.lineIndent;
        skipSeparationSpace(state, false, -1);
        if (state.lineIndent >= nodeIndent) {
          hasPendingContent = true;
          ch = state.input.charCodeAt(state.position);
          continue;
        } else {
          state.position = captureEnd;
          state.line = _line;
          state.lineStart = _lineStart;
          state.lineIndent = _lineIndent;
          break;
        }
      }
      if (hasPendingContent) {
        captureSegment(state, captureStart, captureEnd, false);
        writeFoldedLines(state, state.line - _line);
        captureStart = captureEnd = state.position;
        hasPendingContent = false;
      }
      if (!isWhiteSpace(ch)) {
        captureEnd = state.position + 1;
      }
      ch = state.input.charCodeAt(++state.position);
    }
    captureSegment(state, captureStart, captureEnd, false);
    if (state.result) {
      return true;
    }
    state.kind = _kind;
    state.result = _result;
    return false;
  }
  function readSingleQuotedScalar(state, nodeIndent) {
    let captureStart;
    let captureEnd;
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 39) {
      return false;
    }
    state.kind = "scalar";
    state.result = "";
    state.position++;
    captureStart = captureEnd = state.position;
    while ((ch = state.input.charCodeAt(state.position)) !== 0) {
      if (ch === 39) {
        captureSegment(state, captureStart, state.position, true);
        ch = state.input.charCodeAt(++state.position);
        if (ch === 39) {
          captureStart = state.position;
          state.position++;
          captureEnd = state.position;
        } else {
          return true;
        }
      } else if (isEol(ch)) {
        captureSegment(state, captureStart, captureEnd, true);
        writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
        captureStart = captureEnd = state.position;
      } else if (state.position === state.lineStart && testDocumentSeparator(state)) {
        throwError(state, "unexpected end of the document within a single quoted scalar");
      } else {
        state.position++;
        if (!isWhiteSpace(ch)) {
          captureEnd = state.position;
        }
      }
    }
    throwError(state, "unexpected end of the stream within a single quoted scalar");
  }
  function readDoubleQuotedScalar(state, nodeIndent) {
    let captureStart;
    let captureEnd;
    let tmp;
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 34) {
      return false;
    }
    state.kind = "scalar";
    state.result = "";
    state.position++;
    captureStart = captureEnd = state.position;
    while ((ch = state.input.charCodeAt(state.position)) !== 0) {
      if (ch === 34) {
        captureSegment(state, captureStart, state.position, true);
        state.position++;
        return true;
      } else if (ch === 92) {
        captureSegment(state, captureStart, state.position, true);
        ch = state.input.charCodeAt(++state.position);
        if (isEol(ch)) {
          skipSeparationSpace(state, false, nodeIndent);
        } else if (ch < 256 && simpleEscapeCheck[ch]) {
          state.result += simpleEscapeMap[ch];
          state.position++;
        } else if ((tmp = escapedHexLen(ch)) > 0) {
          let hexLength = tmp;
          let hexResult = 0;
          for (;hexLength > 0; hexLength--) {
            ch = state.input.charCodeAt(++state.position);
            if ((tmp = fromHexCode(ch)) >= 0) {
              hexResult = (hexResult << 4) + tmp;
            } else {
              throwError(state, "expected hexadecimal character");
            }
          }
          state.result += charFromCodepoint(hexResult);
          state.position++;
        } else {
          throwError(state, "unknown escape sequence");
        }
        captureStart = captureEnd = state.position;
      } else if (isEol(ch)) {
        captureSegment(state, captureStart, captureEnd, true);
        writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
        captureStart = captureEnd = state.position;
      } else if (state.position === state.lineStart && testDocumentSeparator(state)) {
        throwError(state, "unexpected end of the document within a double quoted scalar");
      } else {
        state.position++;
        if (!isWhiteSpace(ch)) {
          captureEnd = state.position;
        }
      }
    }
    throwError(state, "unexpected end of the stream within a double quoted scalar");
  }
  function readFlowCollection(state, nodeIndent) {
    let readNext = true;
    let _line;
    let _lineStart;
    let _pos;
    const _tag = state.tag;
    let _result;
    const _anchor = state.anchor;
    let terminator;
    let isPair;
    let isExplicitPair;
    let isMapping;
    const overridableKeys = /* @__PURE__ */ Object.create(null);
    let keyNode;
    let keyTag;
    let valueNode;
    let ch = state.input.charCodeAt(state.position);
    if (ch === 91) {
      terminator = 93;
      isMapping = false;
      _result = [];
    } else if (ch === 123) {
      terminator = 125;
      isMapping = true;
      _result = {};
    } else {
      return false;
    }
    if (state.anchor !== null) {
      storeAnchor(state, state.anchor, _result);
    }
    ch = state.input.charCodeAt(++state.position);
    while (ch !== 0) {
      skipSeparationSpace(state, true, nodeIndent);
      ch = state.input.charCodeAt(state.position);
      if (ch === terminator) {
        state.position++;
        state.tag = _tag;
        state.anchor = _anchor;
        state.kind = isMapping ? "mapping" : "sequence";
        state.result = _result;
        return true;
      } else if (!readNext) {
        throwError(state, "missed comma between flow collection entries");
      } else if (ch === 44) {
        throwError(state, "expected the node content, but found ','");
      }
      keyTag = keyNode = valueNode = null;
      isPair = isExplicitPair = false;
      if (ch === 63) {
        const following = state.input.charCodeAt(state.position + 1);
        if (isWsOrEol(following)) {
          isPair = isExplicitPair = true;
          state.position++;
          skipSeparationSpace(state, true, nodeIndent);
        }
      }
      _line = state.line;
      _lineStart = state.lineStart;
      _pos = state.position;
      composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
      keyTag = state.tag;
      keyNode = state.result;
      skipSeparationSpace(state, true, nodeIndent);
      ch = state.input.charCodeAt(state.position);
      if ((isExplicitPair || state.line === _line) && ch === 58) {
        isPair = true;
        ch = state.input.charCodeAt(++state.position);
        skipSeparationSpace(state, true, nodeIndent);
        composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
        valueNode = state.result;
      }
      if (isMapping) {
        storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _line, _lineStart, _pos);
      } else if (isPair) {
        _result.push(storeMappingPair(state, null, overridableKeys, keyTag, keyNode, valueNode, _line, _lineStart, _pos));
      } else {
        _result.push(keyNode);
      }
      skipSeparationSpace(state, true, nodeIndent);
      ch = state.input.charCodeAt(state.position);
      if (ch === 44) {
        readNext = true;
        ch = state.input.charCodeAt(++state.position);
      } else {
        readNext = false;
      }
    }
    throwError(state, "unexpected end of the stream within a flow collection");
  }
  function readBlockScalar(state, nodeIndent) {
    let folding;
    let chomping = CHOMPING_CLIP;
    let didReadContent = false;
    let detectedIndent = false;
    let textIndent = nodeIndent;
    let emptyLines = 0;
    let atMoreIndented = false;
    let tmp;
    let ch = state.input.charCodeAt(state.position);
    if (ch === 124) {
      folding = false;
    } else if (ch === 62) {
      folding = true;
    } else {
      return false;
    }
    state.kind = "scalar";
    state.result = "";
    while (ch !== 0) {
      ch = state.input.charCodeAt(++state.position);
      if (ch === 43 || ch === 45) {
        if (CHOMPING_CLIP === chomping) {
          chomping = ch === 43 ? CHOMPING_KEEP : CHOMPING_STRIP;
        } else {
          throwError(state, "repeat of a chomping mode identifier");
        }
      } else if ((tmp = fromDecimalCode(ch)) >= 0) {
        if (tmp === 0) {
          throwError(state, "bad explicit indentation width of a block scalar; it cannot be less than one");
        } else if (!detectedIndent) {
          textIndent = nodeIndent + tmp - 1;
          detectedIndent = true;
        } else {
          throwError(state, "repeat of an indentation width identifier");
        }
      } else {
        break;
      }
    }
    if (isWhiteSpace(ch)) {
      do {
        ch = state.input.charCodeAt(++state.position);
      } while (isWhiteSpace(ch));
      if (ch === 35) {
        do {
          ch = state.input.charCodeAt(++state.position);
        } while (!isEol(ch) && ch !== 0);
      }
    }
    while (ch !== 0) {
      readLineBreak(state);
      state.lineIndent = 0;
      ch = state.input.charCodeAt(state.position);
      while ((!detectedIndent || state.lineIndent < textIndent) && ch === 32) {
        state.lineIndent++;
        ch = state.input.charCodeAt(++state.position);
      }
      if (!detectedIndent && state.lineIndent > textIndent) {
        textIndent = state.lineIndent;
      }
      if (isEol(ch)) {
        emptyLines++;
        continue;
      }
      if (!detectedIndent && textIndent === 0) {
        throwError(state, "missing indentation for block scalar");
      }
      if (state.lineIndent < textIndent) {
        if (chomping === CHOMPING_KEEP) {
          state.result += common2.repeat(`
`, didReadContent ? 1 + emptyLines : emptyLines);
        } else if (chomping === CHOMPING_CLIP) {
          if (didReadContent) {
            state.result += `
`;
          }
        }
        break;
      }
      if (folding) {
        if (isWhiteSpace(ch)) {
          atMoreIndented = true;
          state.result += common2.repeat(`
`, didReadContent ? 1 + emptyLines : emptyLines);
        } else if (atMoreIndented) {
          atMoreIndented = false;
          state.result += common2.repeat(`
`, emptyLines + 1);
        } else if (emptyLines === 0) {
          if (didReadContent) {
            state.result += " ";
          }
        } else {
          state.result += common2.repeat(`
`, emptyLines);
        }
      } else {
        state.result += common2.repeat(`
`, didReadContent ? 1 + emptyLines : emptyLines);
      }
      didReadContent = true;
      detectedIndent = true;
      emptyLines = 0;
      const captureStart = state.position;
      while (!isEol(ch) && ch !== 0) {
        ch = state.input.charCodeAt(++state.position);
      }
      captureSegment(state, captureStart, state.position, false);
    }
    return true;
  }
  function readBlockSequence(state, nodeIndent) {
    const _tag = state.tag;
    const _anchor = state.anchor;
    const _result = [];
    let detected = false;
    if (state.firstTabInLine !== -1)
      return false;
    if (state.anchor !== null) {
      storeAnchor(state, state.anchor, _result);
    }
    let ch = state.input.charCodeAt(state.position);
    while (ch !== 0) {
      if (state.firstTabInLine !== -1) {
        state.position = state.firstTabInLine;
        throwError(state, "tab characters must not be used in indentation");
      }
      if (ch !== 45) {
        break;
      }
      const following = state.input.charCodeAt(state.position + 1);
      if (!isWsOrEol(following)) {
        break;
      }
      detected = true;
      state.position++;
      if (skipSeparationSpace(state, true, -1)) {
        if (state.lineIndent <= nodeIndent) {
          _result.push(null);
          ch = state.input.charCodeAt(state.position);
          continue;
        }
      }
      const _line = state.line;
      composeNode(state, nodeIndent, CONTEXT_BLOCK_IN, false, true);
      _result.push(state.result);
      skipSeparationSpace(state, true, -1);
      ch = state.input.charCodeAt(state.position);
      if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) {
        throwError(state, "bad indentation of a sequence entry");
      } else if (state.lineIndent < nodeIndent) {
        break;
      }
    }
    if (detected) {
      state.tag = _tag;
      state.anchor = _anchor;
      state.kind = "sequence";
      state.result = _result;
      return true;
    }
    return false;
  }
  function readBlockMapping(state, nodeIndent, flowIndent) {
    let allowCompact;
    let _keyLine;
    let _keyLineStart;
    let _keyPos;
    const _tag = state.tag;
    const _anchor = state.anchor;
    const _result = {};
    const overridableKeys = /* @__PURE__ */ Object.create(null);
    let keyTag = null;
    let keyNode = null;
    let valueNode = null;
    let atExplicitKey = false;
    let detected = false;
    if (state.firstTabInLine !== -1)
      return false;
    if (state.anchor !== null) {
      storeAnchor(state, state.anchor, _result);
    }
    let ch = state.input.charCodeAt(state.position);
    while (ch !== 0) {
      if (!atExplicitKey && state.firstTabInLine !== -1) {
        state.position = state.firstTabInLine;
        throwError(state, "tab characters must not be used in indentation");
      }
      const following = state.input.charCodeAt(state.position + 1);
      const _line = state.line;
      if ((ch === 63 || ch === 58) && isWsOrEol(following)) {
        if (ch === 63) {
          if (atExplicitKey) {
            storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
            keyTag = keyNode = valueNode = null;
          }
          detected = true;
          atExplicitKey = true;
          allowCompact = true;
        } else if (atExplicitKey) {
          atExplicitKey = false;
          allowCompact = true;
        } else {
          throwError(state, "incomplete explicit mapping pair; a key node is missed; or followed by a non-tabulated empty line");
        }
        state.position += 1;
        ch = following;
      } else {
        _keyLine = state.line;
        _keyLineStart = state.lineStart;
        _keyPos = state.position;
        if (!composeNode(state, flowIndent, CONTEXT_FLOW_OUT, false, true)) {
          break;
        }
        if (state.line === _line) {
          ch = state.input.charCodeAt(state.position);
          while (isWhiteSpace(ch)) {
            ch = state.input.charCodeAt(++state.position);
          }
          if (ch === 58) {
            ch = state.input.charCodeAt(++state.position);
            if (!isWsOrEol(ch)) {
              throwError(state, "a whitespace character is expected after the key-value separator within a block mapping");
            }
            if (atExplicitKey) {
              storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
              keyTag = keyNode = valueNode = null;
            }
            detected = true;
            atExplicitKey = false;
            allowCompact = false;
            keyTag = state.tag;
            keyNode = state.result;
          } else if (detected) {
            throwError(state, "can not read an implicit mapping pair; a colon is missed");
          } else {
            state.tag = _tag;
            state.anchor = _anchor;
            return true;
          }
        } else if (detected) {
          throwError(state, "can not read a block mapping entry; a multiline key may not be an implicit key");
        } else {
          state.tag = _tag;
          state.anchor = _anchor;
          return true;
        }
      }
      if (state.line === _line || state.lineIndent > nodeIndent) {
        if (atExplicitKey) {
          _keyLine = state.line;
          _keyLineStart = state.lineStart;
          _keyPos = state.position;
        }
        if (composeNode(state, nodeIndent, CONTEXT_BLOCK_OUT, true, allowCompact)) {
          if (atExplicitKey) {
            keyNode = state.result;
          } else {
            valueNode = state.result;
          }
        }
        if (!atExplicitKey) {
          storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _keyLine, _keyLineStart, _keyPos);
          keyTag = keyNode = valueNode = null;
        }
        skipSeparationSpace(state, true, -1);
        ch = state.input.charCodeAt(state.position);
      }
      if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) {
        throwError(state, "bad indentation of a mapping entry");
      } else if (state.lineIndent < nodeIndent) {
        break;
      }
    }
    if (atExplicitKey) {
      storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
    }
    if (detected) {
      state.tag = _tag;
      state.anchor = _anchor;
      state.kind = "mapping";
      state.result = _result;
    }
    return detected;
  }
  function readTagProperty(state) {
    let isVerbatim = false;
    let isNamed = false;
    let tagHandle;
    let tagName;
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 33)
      return false;
    if (state.tag !== null) {
      throwError(state, "duplication of a tag property");
    }
    ch = state.input.charCodeAt(++state.position);
    if (ch === 60) {
      isVerbatim = true;
      ch = state.input.charCodeAt(++state.position);
    } else if (ch === 33) {
      isNamed = true;
      tagHandle = "!!";
      ch = state.input.charCodeAt(++state.position);
    } else {
      tagHandle = "!";
    }
    let _position = state.position;
    if (isVerbatim) {
      do {
        ch = state.input.charCodeAt(++state.position);
      } while (ch !== 0 && ch !== 62);
      if (state.position < state.length) {
        tagName = state.input.slice(_position, state.position);
        ch = state.input.charCodeAt(++state.position);
      } else {
        throwError(state, "unexpected end of the stream within a verbatim tag");
      }
    } else {
      while (ch !== 0 && !isWsOrEol(ch)) {
        if (ch === 33) {
          if (!isNamed) {
            tagHandle = state.input.slice(_position - 1, state.position + 1);
            if (!PATTERN_TAG_HANDLE.test(tagHandle)) {
              throwError(state, "named tag handle cannot contain such characters");
            }
            isNamed = true;
            _position = state.position + 1;
          } else {
            throwError(state, "tag suffix cannot contain exclamation marks");
          }
        }
        ch = state.input.charCodeAt(++state.position);
      }
      tagName = state.input.slice(_position, state.position);
      if (PATTERN_FLOW_INDICATORS.test(tagName)) {
        throwError(state, "tag suffix cannot contain flow indicator characters");
      }
    }
    if (tagName && !PATTERN_TAG_URI.test(tagName)) {
      throwError(state, "tag name cannot contain such characters: " + tagName);
    }
    try {
      tagName = decodeURIComponent(tagName);
    } catch (err) {
      throwError(state, "tag name is malformed: " + tagName);
    }
    if (isVerbatim) {
      state.tag = tagName;
    } else if (_hasOwnProperty.call(state.tagMap, tagHandle)) {
      state.tag = state.tagMap[tagHandle] + tagName;
    } else if (tagHandle === "!") {
      state.tag = "!" + tagName;
    } else if (tagHandle === "!!") {
      state.tag = "tag:yaml.org,2002:" + tagName;
    } else {
      throwError(state, 'undeclared tag handle "' + tagHandle + '"');
    }
    return true;
  }
  function readAnchorProperty(state) {
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 38)
      return false;
    if (state.anchor !== null) {
      throwError(state, "duplication of an anchor property");
    }
    ch = state.input.charCodeAt(++state.position);
    const _position = state.position;
    while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) {
      ch = state.input.charCodeAt(++state.position);
    }
    if (state.position === _position) {
      throwError(state, "name of an anchor node must contain at least one character");
    }
    state.anchor = state.input.slice(_position, state.position);
    return true;
  }
  function readAlias(state) {
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 42)
      return false;
    ch = state.input.charCodeAt(++state.position);
    const _position = state.position;
    while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) {
      ch = state.input.charCodeAt(++state.position);
    }
    if (state.position === _position) {
      throwError(state, "name of an alias node must contain at least one character");
    }
    const alias = state.input.slice(_position, state.position);
    if (!_hasOwnProperty.call(state.anchorMap, alias)) {
      throwError(state, 'unidentified alias "' + alias + '"');
    }
    state.result = state.anchorMap[alias];
    skipSeparationSpace(state, true, -1);
    return true;
  }
  function tryReadBlockMappingFromProperty(state, propertyStart, nodeIndent, flowIndent) {
    const fallbackState = snapshotState(state);
    beginAnchorTransaction(state);
    restoreState(state, propertyStart);
    state.tag = null;
    state.anchor = null;
    state.kind = null;
    state.result = null;
    if (readBlockMapping(state, nodeIndent, flowIndent) && state.kind === "mapping") {
      commitAnchorTransaction(state);
      return true;
    }
    rollbackAnchorTransaction(state);
    restoreState(state, fallbackState);
    return false;
  }
  function composeNode(state, parentIndent, nodeContext, allowToSeek, allowCompact) {
    let allowBlockScalars;
    let allowBlockCollections;
    let indentStatus = 1;
    let atNewLine = false;
    let hasContent = false;
    let propertyStart = null;
    let type2;
    let flowIndent;
    let blockIndent;
    if (state.depth >= state.maxDepth) {
      throwError(state, "nesting exceeded maxDepth (" + state.maxDepth + ")");
    }
    state.depth += 1;
    if (state.listener !== null) {
      state.listener("open", state);
    }
    state.tag = null;
    state.anchor = null;
    state.kind = null;
    state.result = null;
    const allowBlockStyles = allowBlockScalars = allowBlockCollections = CONTEXT_BLOCK_OUT === nodeContext || CONTEXT_BLOCK_IN === nodeContext;
    if (allowToSeek) {
      if (skipSeparationSpace(state, true, -1)) {
        atNewLine = true;
        if (state.lineIndent > parentIndent) {
          indentStatus = 1;
        } else if (state.lineIndent === parentIndent) {
          indentStatus = 0;
        } else if (state.lineIndent < parentIndent) {
          indentStatus = -1;
        }
      }
    }
    if (indentStatus === 1) {
      while (true) {
        const ch = state.input.charCodeAt(state.position);
        const propertyState = snapshotState(state);
        if (atNewLine && (ch === 33 && state.tag !== null || ch === 38 && state.anchor !== null)) {
          break;
        }
        if (!readTagProperty(state) && !readAnchorProperty(state)) {
          break;
        }
        if (propertyStart === null) {
          propertyStart = propertyState;
        }
        if (skipSeparationSpace(state, true, -1)) {
          atNewLine = true;
          allowBlockCollections = allowBlockStyles;
          if (state.lineIndent > parentIndent) {
            indentStatus = 1;
          } else if (state.lineIndent === parentIndent) {
            indentStatus = 0;
          } else if (state.lineIndent < parentIndent) {
            indentStatus = -1;
          }
        } else {
          allowBlockCollections = false;
        }
      }
    }
    if (allowBlockCollections) {
      allowBlockCollections = atNewLine || allowCompact;
    }
    if (indentStatus === 1 || CONTEXT_BLOCK_OUT === nodeContext) {
      if (CONTEXT_FLOW_IN === nodeContext || CONTEXT_FLOW_OUT === nodeContext) {
        flowIndent = parentIndent;
      } else {
        flowIndent = parentIndent + 1;
      }
      blockIndent = state.position - state.lineStart;
      if (indentStatus === 1) {
        if (allowBlockCollections && (readBlockSequence(state, blockIndent) || readBlockMapping(state, blockIndent, flowIndent)) || readFlowCollection(state, flowIndent)) {
          hasContent = true;
        } else {
          const ch = state.input.charCodeAt(state.position);
          if (propertyStart !== null && allowBlockStyles && !allowBlockCollections && ch !== 124 && ch !== 62 && tryReadBlockMappingFromProperty(state, propertyStart, propertyStart.position - propertyStart.lineStart, flowIndent)) {
            hasContent = true;
          } else if (allowBlockScalars && readBlockScalar(state, flowIndent) || readSingleQuotedScalar(state, flowIndent) || readDoubleQuotedScalar(state, flowIndent)) {
            hasContent = true;
          } else if (readAlias(state)) {
            hasContent = true;
            if (state.tag !== null || state.anchor !== null) {
              throwError(state, "alias node should not have any properties");
            }
          } else if (readPlainScalar(state, flowIndent, CONTEXT_FLOW_IN === nodeContext)) {
            hasContent = true;
            if (state.tag === null) {
              state.tag = "?";
            }
          }
          if (state.anchor !== null) {
            storeAnchor(state, state.anchor, state.result);
          }
        }
      } else if (indentStatus === 0) {
        hasContent = allowBlockCollections && readBlockSequence(state, blockIndent);
      }
    }
    if (state.tag === null) {
      if (state.anchor !== null) {
        storeAnchor(state, state.anchor, state.result);
      }
    } else if (state.tag === "?") {
      if (state.result !== null && state.kind !== "scalar") {
        throwError(state, 'unacceptable node kind for !<?> tag; it should be "scalar", not "' + state.kind + '"');
      }
      for (let typeIndex = 0, typeQuantity = state.implicitTypes.length;typeIndex < typeQuantity; typeIndex += 1) {
        type2 = state.implicitTypes[typeIndex];
        if (type2.resolve(state.result)) {
          state.result = type2.construct(state.result);
          state.tag = type2.tag;
          if (state.anchor !== null) {
            storeAnchor(state, state.anchor, state.result);
          }
          break;
        }
      }
    } else if (state.tag !== "!") {
      if (_hasOwnProperty.call(state.typeMap[state.kind || "fallback"], state.tag)) {
        type2 = state.typeMap[state.kind || "fallback"][state.tag];
      } else {
        type2 = null;
        const typeList = state.typeMap.multi[state.kind || "fallback"];
        for (let typeIndex = 0, typeQuantity = typeList.length;typeIndex < typeQuantity; typeIndex += 1) {
          if (state.tag.slice(0, typeList[typeIndex].tag.length) === typeList[typeIndex].tag) {
            type2 = typeList[typeIndex];
            break;
          }
        }
      }
      if (!type2) {
        throwError(state, "unknown tag !<" + state.tag + ">");
      }
      if (state.result !== null && type2.kind !== state.kind) {
        throwError(state, "unacceptable node kind for !<" + state.tag + '> tag; it should be "' + type2.kind + '", not "' + state.kind + '"');
      }
      if (!type2.resolve(state.result, state.tag)) {
        throwError(state, "cannot resolve a node with !<" + state.tag + "> explicit tag");
      } else {
        state.result = type2.construct(state.result, state.tag);
        if (state.anchor !== null) {
          storeAnchor(state, state.anchor, state.result);
        }
      }
    }
    if (state.listener !== null) {
      state.listener("close", state);
    }
    state.depth -= 1;
    return state.tag !== null || state.anchor !== null || hasContent;
  }
  function readDocument(state) {
    const documentStart = state.position;
    let hasDirectives = false;
    let ch;
    state.version = null;
    state.checkLineBreaks = state.legacy;
    state.tagMap = /* @__PURE__ */ Object.create(null);
    state.anchorMap = /* @__PURE__ */ Object.create(null);
    while ((ch = state.input.charCodeAt(state.position)) !== 0) {
      skipSeparationSpace(state, true, -1);
      ch = state.input.charCodeAt(state.position);
      if (state.lineIndent > 0 || ch !== 37) {
        break;
      }
      hasDirectives = true;
      ch = state.input.charCodeAt(++state.position);
      let _position = state.position;
      while (ch !== 0 && !isWsOrEol(ch)) {
        ch = state.input.charCodeAt(++state.position);
      }
      const directiveName = state.input.slice(_position, state.position);
      const directiveArgs = [];
      if (directiveName.length < 1) {
        throwError(state, "directive name must not be less than one character in length");
      }
      while (ch !== 0) {
        while (isWhiteSpace(ch)) {
          ch = state.input.charCodeAt(++state.position);
        }
        if (ch === 35) {
          do {
            ch = state.input.charCodeAt(++state.position);
          } while (ch !== 0 && !isEol(ch));
          break;
        }
        if (isEol(ch))
          break;
        _position = state.position;
        while (ch !== 0 && !isWsOrEol(ch)) {
          ch = state.input.charCodeAt(++state.position);
        }
        directiveArgs.push(state.input.slice(_position, state.position));
      }
      if (ch !== 0)
        readLineBreak(state);
      if (_hasOwnProperty.call(directiveHandlers, directiveName)) {
        directiveHandlers[directiveName](state, directiveName, directiveArgs);
      } else {
        throwWarning(state, 'unknown document directive "' + directiveName + '"');
      }
    }
    skipSeparationSpace(state, true, -1);
    if (state.lineIndent === 0 && state.input.charCodeAt(state.position) === 45 && state.input.charCodeAt(state.position + 1) === 45 && state.input.charCodeAt(state.position + 2) === 45) {
      state.position += 3;
      skipSeparationSpace(state, true, -1);
    } else if (hasDirectives) {
      throwError(state, "directives end mark is expected");
    }
    composeNode(state, state.lineIndent - 1, CONTEXT_BLOCK_OUT, false, true);
    skipSeparationSpace(state, true, -1);
    if (state.checkLineBreaks && PATTERN_NON_ASCII_LINE_BREAKS.test(state.input.slice(documentStart, state.position))) {
      throwWarning(state, "non-ASCII line breaks are interpreted as content");
    }
    state.documents.push(state.result);
    if (state.position === state.lineStart && testDocumentSeparator(state)) {
      if (state.input.charCodeAt(state.position) === 46) {
        state.position += 3;
        skipSeparationSpace(state, true, -1);
      }
      return;
    }
    if (state.position < state.length - 1) {
      throwError(state, "end of the stream or a document separator is expected");
    }
  }
  function loadDocuments(input, options) {
    input = String(input);
    options = options || {};
    if (input.length !== 0) {
      if (input.charCodeAt(input.length - 1) !== 10 && input.charCodeAt(input.length - 1) !== 13) {
        input += `
`;
      }
      if (input.charCodeAt(0) === 65279) {
        input = input.slice(1);
      }
    }
    const state = new State(input, options);
    const nullpos = input.indexOf("\x00");
    if (nullpos !== -1) {
      state.position = nullpos;
      throwError(state, "null byte is not allowed in input");
    }
    state.input += "\x00";
    while (state.input.charCodeAt(state.position) === 32) {
      state.lineIndent += 1;
      state.position += 1;
    }
    while (state.position < state.length - 1) {
      readDocument(state);
    }
    return state.documents;
  }
  function loadAll2(input, iterator, options) {
    if (iterator !== null && typeof iterator === "object" && typeof options === "undefined") {
      options = iterator;
      iterator = null;
    }
    const documents = loadDocuments(input, options);
    if (typeof iterator !== "function") {
      return documents;
    }
    for (let index = 0, length = documents.length;index < length; index += 1) {
      iterator(documents[index]);
    }
  }
  function load2(input, options) {
    const documents = loadDocuments(input, options);
    if (documents.length === 0) {
      return;
    } else if (documents.length === 1) {
      return documents[0];
    }
    throw new YAMLException2("expected a single document in the stream, but found more");
  }
  loader.loadAll = loadAll2;
  loader.load = load2;
  return loader;
}
function requireDumper() {
  if (hasRequiredDumper)
    return dumper;
  hasRequiredDumper = 1;
  const common2 = requireCommon();
  const YAMLException2 = requireException();
  const DEFAULT_SCHEMA2 = require_default();
  const _toString = Object.prototype.toString;
  const _hasOwnProperty = Object.prototype.hasOwnProperty;
  const CHAR_BOM = 65279;
  const CHAR_TAB = 9;
  const CHAR_LINE_FEED = 10;
  const CHAR_CARRIAGE_RETURN = 13;
  const CHAR_SPACE = 32;
  const CHAR_EXCLAMATION = 33;
  const CHAR_DOUBLE_QUOTE = 34;
  const CHAR_SHARP = 35;
  const CHAR_PERCENT = 37;
  const CHAR_AMPERSAND = 38;
  const CHAR_SINGLE_QUOTE = 39;
  const CHAR_ASTERISK = 42;
  const CHAR_COMMA = 44;
  const CHAR_MINUS = 45;
  const CHAR_COLON = 58;
  const CHAR_EQUALS = 61;
  const CHAR_GREATER_THAN = 62;
  const CHAR_QUESTION = 63;
  const CHAR_COMMERCIAL_AT = 64;
  const CHAR_LEFT_SQUARE_BRACKET = 91;
  const CHAR_RIGHT_SQUARE_BRACKET = 93;
  const CHAR_GRAVE_ACCENT = 96;
  const CHAR_LEFT_CURLY_BRACKET = 123;
  const CHAR_VERTICAL_LINE = 124;
  const CHAR_RIGHT_CURLY_BRACKET = 125;
  const ESCAPE_SEQUENCES = {};
  ESCAPE_SEQUENCES[0] = "\\0";
  ESCAPE_SEQUENCES[7] = "\\a";
  ESCAPE_SEQUENCES[8] = "\\b";
  ESCAPE_SEQUENCES[9] = "\\t";
  ESCAPE_SEQUENCES[10] = "\\n";
  ESCAPE_SEQUENCES[11] = "\\v";
  ESCAPE_SEQUENCES[12] = "\\f";
  ESCAPE_SEQUENCES[13] = "\\r";
  ESCAPE_SEQUENCES[27] = "\\e";
  ESCAPE_SEQUENCES[34] = "\\\"";
  ESCAPE_SEQUENCES[92] = "\\\\";
  ESCAPE_SEQUENCES[133] = "\\N";
  ESCAPE_SEQUENCES[160] = "\\_";
  ESCAPE_SEQUENCES[8232] = "\\L";
  ESCAPE_SEQUENCES[8233] = "\\P";
  const DEPRECATED_BOOLEANS_SYNTAX = [
    "y",
    "Y",
    "yes",
    "Yes",
    "YES",
    "on",
    "On",
    "ON",
    "n",
    "N",
    "no",
    "No",
    "NO",
    "off",
    "Off",
    "OFF"
  ];
  const DEPRECATED_BASE60_SYNTAX = /^[-+]?[0-9_]+(?::[0-9_]+)+(?:\.[0-9_]*)?$/;
  function compileStyleMap(schema2, map2) {
    if (map2 === null)
      return {};
    const result = {};
    const keys = Object.keys(map2);
    for (let index = 0, length = keys.length;index < length; index += 1) {
      let tag = keys[index];
      let style = String(map2[tag]);
      if (tag.slice(0, 2) === "!!") {
        tag = "tag:yaml.org,2002:" + tag.slice(2);
      }
      const type2 = schema2.compiledTypeMap["fallback"][tag];
      if (type2 && _hasOwnProperty.call(type2.styleAliases, style)) {
        style = type2.styleAliases[style];
      }
      result[tag] = style;
    }
    return result;
  }
  function encodeHex(character) {
    let handle;
    let length;
    const string = character.toString(16).toUpperCase();
    if (character <= 255) {
      handle = "x";
      length = 2;
    } else if (character <= 65535) {
      handle = "u";
      length = 4;
    } else if (character <= 4294967295) {
      handle = "U";
      length = 8;
    } else {
      throw new YAMLException2("code point within a string may not be greater than 0xFFFFFFFF");
    }
    return "\\" + handle + common2.repeat("0", length - string.length) + string;
  }
  const QUOTING_TYPE_SINGLE = 1;
  const QUOTING_TYPE_DOUBLE = 2;
  function State(options) {
    this.schema = options["schema"] || DEFAULT_SCHEMA2;
    this.indent = Math.max(1, options["indent"] || 2);
    this.noArrayIndent = options["noArrayIndent"] || false;
    this.skipInvalid = options["skipInvalid"] || false;
    this.flowLevel = common2.isNothing(options["flowLevel"]) ? -1 : options["flowLevel"];
    this.styleMap = compileStyleMap(this.schema, options["styles"] || null);
    this.sortKeys = options["sortKeys"] || false;
    this.lineWidth = options["lineWidth"] || 80;
    this.noRefs = options["noRefs"] || false;
    this.noCompatMode = options["noCompatMode"] || false;
    this.condenseFlow = options["condenseFlow"] || false;
    this.quotingType = options["quotingType"] === '"' ? QUOTING_TYPE_DOUBLE : QUOTING_TYPE_SINGLE;
    this.forceQuotes = options["forceQuotes"] || false;
    this.replacer = typeof options["replacer"] === "function" ? options["replacer"] : null;
    this.implicitTypes = this.schema.compiledImplicit;
    this.explicitTypes = this.schema.compiledExplicit;
    this.tag = null;
    this.result = "";
    this.duplicates = [];
    this.usedDuplicates = null;
  }
  function indentString(string, spaces) {
    const ind = common2.repeat(" ", spaces);
    let position = 0;
    let result = "";
    const length = string.length;
    while (position < length) {
      let line;
      const next = string.indexOf(`
`, position);
      if (next === -1) {
        line = string.slice(position);
        position = length;
      } else {
        line = string.slice(position, next + 1);
        position = next + 1;
      }
      if (line.length && line !== `
`)
        result += ind;
      result += line;
    }
    return result;
  }
  function generateNextLine(state, level) {
    return `
` + common2.repeat(" ", state.indent * level);
  }
  function testImplicitResolving(state, str2) {
    for (let index = 0, length = state.implicitTypes.length;index < length; index += 1) {
      const type2 = state.implicitTypes[index];
      if (type2.resolve(str2)) {
        return true;
      }
    }
    return false;
  }
  function isWhitespace(c) {
    return c === CHAR_SPACE || c === CHAR_TAB;
  }
  function isPrintable(c) {
    return c >= 32 && c <= 126 || c >= 161 && c <= 55295 && c !== 8232 && c !== 8233 || c >= 57344 && c <= 65533 && c !== CHAR_BOM || c >= 65536 && c <= 1114111;
  }
  function isNsCharOrWhitespace(c) {
    return isPrintable(c) && c !== CHAR_BOM && c !== CHAR_CARRIAGE_RETURN && c !== CHAR_LINE_FEED;
  }
  function isPlainSafe(c, prev, inblock) {
    const cIsNsCharOrWhitespace = isNsCharOrWhitespace(c);
    const cIsNsChar = cIsNsCharOrWhitespace && !isWhitespace(c);
    return (inblock ? cIsNsCharOrWhitespace : cIsNsCharOrWhitespace && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET) && c !== CHAR_SHARP && !(prev === CHAR_COLON && !cIsNsChar) || isNsCharOrWhitespace(prev) && !isWhitespace(prev) && c === CHAR_SHARP || prev === CHAR_COLON && cIsNsChar;
  }
  function isPlainSafeFirst(c) {
    return isPrintable(c) && c !== CHAR_BOM && !isWhitespace(c) && c !== CHAR_MINUS && c !== CHAR_QUESTION && c !== CHAR_COLON && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET && c !== CHAR_SHARP && c !== CHAR_AMPERSAND && c !== CHAR_ASTERISK && c !== CHAR_EXCLAMATION && c !== CHAR_VERTICAL_LINE && c !== CHAR_EQUALS && c !== CHAR_GREATER_THAN && c !== CHAR_SINGLE_QUOTE && c !== CHAR_DOUBLE_QUOTE && c !== CHAR_PERCENT && c !== CHAR_COMMERCIAL_AT && c !== CHAR_GRAVE_ACCENT;
  }
  function isPlainSafeLast(c) {
    return !isWhitespace(c) && c !== CHAR_COLON;
  }
  function codePointAt(string, pos) {
    const first = string.charCodeAt(pos);
    let second;
    if (first >= 55296 && first <= 56319 && pos + 1 < string.length) {
      second = string.charCodeAt(pos + 1);
      if (second >= 56320 && second <= 57343) {
        return (first - 55296) * 1024 + second - 56320 + 65536;
      }
    }
    return first;
  }
  function needIndentIndicator(string) {
    const leadingSpaceRe = /^\n* /;
    return leadingSpaceRe.test(string);
  }
  const STYLE_PLAIN = 1;
  const STYLE_SINGLE = 2;
  const STYLE_LITERAL = 3;
  const STYLE_FOLDED = 4;
  const STYLE_DOUBLE = 5;
  function chooseScalarStyle(string, singleLineOnly, indentPerLevel, lineWidth, testAmbiguousType, quotingType, forceQuotes, inblock) {
    let i;
    let char = 0;
    let prevChar = null;
    let hasLineBreak = false;
    let hasFoldableLine = false;
    const shouldTrackWidth = lineWidth !== -1;
    let previousLineBreak = -1;
    let plain = isPlainSafeFirst(codePointAt(string, 0)) && isPlainSafeLast(codePointAt(string, string.length - 1));
    if (singleLineOnly || forceQuotes) {
      for (i = 0;i < string.length; char >= 65536 ? i += 2 : i++) {
        char = codePointAt(string, i);
        if (!isPrintable(char)) {
          return STYLE_DOUBLE;
        }
        plain = plain && isPlainSafe(char, prevChar, inblock);
        prevChar = char;
      }
    } else {
      for (i = 0;i < string.length; char >= 65536 ? i += 2 : i++) {
        char = codePointAt(string, i);
        if (char === CHAR_LINE_FEED) {
          hasLineBreak = true;
          if (shouldTrackWidth) {
            hasFoldableLine = hasFoldableLine || i - previousLineBreak - 1 > lineWidth && string[previousLineBreak + 1] !== " ";
            previousLineBreak = i;
          }
        } else if (!isPrintable(char)) {
          return STYLE_DOUBLE;
        }
        plain = plain && isPlainSafe(char, prevChar, inblock);
        prevChar = char;
      }
      hasFoldableLine = hasFoldableLine || shouldTrackWidth && (i - previousLineBreak - 1 > lineWidth && string[previousLineBreak + 1] !== " ");
    }
    if (!hasLineBreak && !hasFoldableLine) {
      if (plain && !forceQuotes && !testAmbiguousType(string)) {
        return STYLE_PLAIN;
      }
      return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
    }
    if (indentPerLevel > 9 && needIndentIndicator(string)) {
      return STYLE_DOUBLE;
    }
    if (!forceQuotes) {
      return hasFoldableLine ? STYLE_FOLDED : STYLE_LITERAL;
    }
    return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
  }
  function writeScalar(state, string, level, iskey, inblock) {
    state.dump = function() {
      if (string.length === 0) {
        return state.quotingType === QUOTING_TYPE_DOUBLE ? '""' : "''";
      }
      if (!state.noCompatMode) {
        if (DEPRECATED_BOOLEANS_SYNTAX.indexOf(string) !== -1 || DEPRECATED_BASE60_SYNTAX.test(string)) {
          return state.quotingType === QUOTING_TYPE_DOUBLE ? '"' + string + '"' : "'" + string + "'";
        }
      }
      const indent = state.indent * Math.max(1, level);
      const lineWidth = state.lineWidth === -1 ? -1 : Math.max(Math.min(state.lineWidth, 40), state.lineWidth - indent);
      const singleLineOnly = iskey || state.flowLevel > -1 && level >= state.flowLevel;
      function testAmbiguity(string2) {
        return testImplicitResolving(state, string2);
      }
      switch (chooseScalarStyle(string, singleLineOnly, state.indent, lineWidth, testAmbiguity, state.quotingType, state.forceQuotes && !iskey, inblock)) {
        case STYLE_PLAIN:
          return string;
        case STYLE_SINGLE:
          return "'" + string.replace(/'/g, "''") + "'";
        case STYLE_LITERAL:
          return "|" + blockHeader(string, state.indent) + dropEndingNewline(indentString(string, indent));
        case STYLE_FOLDED:
          return ">" + blockHeader(string, state.indent) + dropEndingNewline(indentString(foldString(string, lineWidth), indent));
        case STYLE_DOUBLE:
          return '"' + escapeString(string) + '"';
        default:
          throw new YAMLException2("impossible error: invalid scalar style");
      }
    }();
  }
  function blockHeader(string, indentPerLevel) {
    const indentIndicator = needIndentIndicator(string) ? String(indentPerLevel) : "";
    const clip = string[string.length - 1] === `
`;
    const keep = clip && (string[string.length - 2] === `
` || string === `
`);
    const chomp = keep ? "+" : clip ? "" : "-";
    return indentIndicator + chomp + `
`;
  }
  function dropEndingNewline(string) {
    return string[string.length - 1] === `
` ? string.slice(0, -1) : string;
  }
  function foldString(string, width) {
    const lineRe = /(\n+)([^\n]*)/g;
    let result = function() {
      let nextLF = string.indexOf(`
`);
      nextLF = nextLF !== -1 ? nextLF : string.length;
      lineRe.lastIndex = nextLF;
      return foldLine(string.slice(0, nextLF), width);
    }();
    let prevMoreIndented = string[0] === `
` || string[0] === " ";
    let moreIndented;
    let match;
    while (match = lineRe.exec(string)) {
      const prefix = match[1];
      const line = match[2];
      moreIndented = line[0] === " ";
      result += prefix + (!prevMoreIndented && !moreIndented && line !== "" ? `
` : "") + foldLine(line, width);
      prevMoreIndented = moreIndented;
    }
    return result;
  }
  function foldLine(line, width) {
    if (line === "" || line[0] === " ")
      return line;
    const breakRe = / [^ ]/g;
    let match;
    let start = 0;
    let end;
    let curr = 0;
    let next = 0;
    let result = "";
    while (match = breakRe.exec(line)) {
      next = match.index;
      if (next - start > width) {
        end = curr > start ? curr : next;
        result += `
` + line.slice(start, end);
        start = end + 1;
      }
      curr = next;
    }
    result += `
`;
    if (line.length - start > width && curr > start) {
      result += line.slice(start, curr) + `
` + line.slice(curr + 1);
    } else {
      result += line.slice(start);
    }
    return result.slice(1);
  }
  function escapeString(string) {
    let result = "";
    let char = 0;
    for (let i = 0;i < string.length; char >= 65536 ? i += 2 : i++) {
      char = codePointAt(string, i);
      const escapeSeq = ESCAPE_SEQUENCES[char];
      if (!escapeSeq && isPrintable(char)) {
        result += string[i];
        if (char >= 65536)
          result += string[i + 1];
      } else {
        result += escapeSeq || encodeHex(char);
      }
    }
    return result;
  }
  function writeFlowSequence(state, level, object) {
    let _result = "";
    const _tag = state.tag;
    for (let index = 0, length = object.length;index < length; index += 1) {
      let value = object[index];
      if (state.replacer) {
        value = state.replacer.call(object, String(index), value);
      }
      if (writeNode(state, level, value, false, false) || typeof value === "undefined" && writeNode(state, level, null, false, false)) {
        if (_result !== "")
          _result += "," + (!state.condenseFlow ? " " : "");
        _result += state.dump;
      }
    }
    state.tag = _tag;
    state.dump = "[" + _result + "]";
  }
  function writeBlockSequence(state, level, object, compact) {
    let _result = "";
    const _tag = state.tag;
    for (let index = 0, length = object.length;index < length; index += 1) {
      let value = object[index];
      if (state.replacer) {
        value = state.replacer.call(object, String(index), value);
      }
      if (writeNode(state, level + 1, value, true, true, false, true) || typeof value === "undefined" && writeNode(state, level + 1, null, true, true, false, true)) {
        if (!compact || _result !== "") {
          _result += generateNextLine(state, level);
        }
        if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) {
          _result += "-";
        } else {
          _result += "- ";
        }
        _result += state.dump;
      }
    }
    state.tag = _tag;
    state.dump = _result || "[]";
  }
  function writeFlowMapping(state, level, object) {
    let _result = "";
    const _tag = state.tag;
    const objectKeyList = Object.keys(object);
    for (let index = 0, length = objectKeyList.length;index < length; index += 1) {
      let pairBuffer = "";
      if (_result !== "")
        pairBuffer += ", ";
      if (state.condenseFlow)
        pairBuffer += '"';
      const objectKey = objectKeyList[index];
      let objectValue = object[objectKey];
      if (state.replacer) {
        objectValue = state.replacer.call(object, objectKey, objectValue);
      }
      if (!writeNode(state, level, objectKey, false, false)) {
        continue;
      }
      if (state.dump.length > 1024)
        pairBuffer += "? ";
      pairBuffer += state.dump + (state.condenseFlow ? '"' : "") + ":" + (state.condenseFlow ? "" : " ");
      if (!writeNode(state, level, objectValue, false, false)) {
        continue;
      }
      pairBuffer += state.dump;
      _result += pairBuffer;
    }
    state.tag = _tag;
    state.dump = "{" + _result + "}";
  }
  function writeBlockMapping(state, level, object, compact) {
    let _result = "";
    const _tag = state.tag;
    const objectKeyList = Object.keys(object);
    if (state.sortKeys === true) {
      objectKeyList.sort();
    } else if (typeof state.sortKeys === "function") {
      objectKeyList.sort(state.sortKeys);
    } else if (state.sortKeys) {
      throw new YAMLException2("sortKeys must be a boolean or a function");
    }
    for (let index = 0, length = objectKeyList.length;index < length; index += 1) {
      let pairBuffer = "";
      if (!compact || _result !== "") {
        pairBuffer += generateNextLine(state, level);
      }
      const objectKey = objectKeyList[index];
      let objectValue = object[objectKey];
      if (state.replacer) {
        objectValue = state.replacer.call(object, objectKey, objectValue);
      }
      if (!writeNode(state, level + 1, objectKey, true, true, true)) {
        continue;
      }
      const explicitPair = state.tag !== null && state.tag !== "?" || state.dump && state.dump.length > 1024;
      if (explicitPair) {
        if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) {
          pairBuffer += "?";
        } else {
          pairBuffer += "? ";
        }
      }
      pairBuffer += state.dump;
      if (explicitPair) {
        pairBuffer += generateNextLine(state, level);
      }
      if (!writeNode(state, level + 1, objectValue, true, explicitPair)) {
        continue;
      }
      if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) {
        pairBuffer += ":";
      } else {
        pairBuffer += ": ";
      }
      pairBuffer += state.dump;
      _result += pairBuffer;
    }
    state.tag = _tag;
    state.dump = _result || "{}";
  }
  function detectType(state, object, explicit) {
    const typeList = explicit ? state.explicitTypes : state.implicitTypes;
    for (let index = 0, length = typeList.length;index < length; index += 1) {
      const type2 = typeList[index];
      if ((type2.instanceOf || type2.predicate) && (!type2.instanceOf || typeof object === "object" && object instanceof type2.instanceOf) && (!type2.predicate || type2.predicate(object))) {
        if (explicit) {
          if (type2.multi && type2.representName) {
            state.tag = type2.representName(object);
          } else {
            state.tag = type2.tag;
          }
        } else {
          state.tag = "?";
        }
        if (type2.represent) {
          const style = state.styleMap[type2.tag] || type2.defaultStyle;
          let _result;
          if (_toString.call(type2.represent) === "[object Function]") {
            _result = type2.represent(object, style);
          } else if (_hasOwnProperty.call(type2.represent, style)) {
            _result = type2.represent[style](object, style);
          } else {
            throw new YAMLException2("!<" + type2.tag + '> tag resolver accepts not "' + style + '" style');
          }
          state.dump = _result;
        }
        return true;
      }
    }
    return false;
  }
  function writeNode(state, level, object, block, compact, iskey, isblockseq) {
    state.tag = null;
    state.dump = object;
    if (!detectType(state, object, false)) {
      detectType(state, object, true);
    }
    const type2 = _toString.call(state.dump);
    const inblock = block;
    if (block) {
      block = state.flowLevel < 0 || state.flowLevel > level;
    }
    const objectOrArray = type2 === "[object Object]" || type2 === "[object Array]";
    let duplicateIndex;
    let duplicate;
    if (objectOrArray) {
      duplicateIndex = state.duplicates.indexOf(object);
      duplicate = duplicateIndex !== -1;
    }
    if (state.tag !== null && state.tag !== "?" || duplicate || state.indent !== 2 && level > 0) {
      compact = false;
    }
    if (duplicate && state.usedDuplicates[duplicateIndex]) {
      state.dump = "*ref_" + duplicateIndex;
    } else {
      if (objectOrArray && duplicate && !state.usedDuplicates[duplicateIndex]) {
        state.usedDuplicates[duplicateIndex] = true;
      }
      if (type2 === "[object Object]") {
        if (block && Object.keys(state.dump).length !== 0) {
          writeBlockMapping(state, level, state.dump, compact);
          if (duplicate) {
            state.dump = "&ref_" + duplicateIndex + state.dump;
          }
        } else {
          writeFlowMapping(state, level, state.dump);
          if (duplicate) {
            state.dump = "&ref_" + duplicateIndex + " " + state.dump;
          }
        }
      } else if (type2 === "[object Array]") {
        if (block && state.dump.length !== 0) {
          if (state.noArrayIndent && !isblockseq && level > 0) {
            writeBlockSequence(state, level - 1, state.dump, compact);
          } else {
            writeBlockSequence(state, level, state.dump, compact);
          }
          if (duplicate) {
            state.dump = "&ref_" + duplicateIndex + state.dump;
          }
        } else {
          writeFlowSequence(state, level, state.dump);
          if (duplicate) {
            state.dump = "&ref_" + duplicateIndex + " " + state.dump;
          }
        }
      } else if (type2 === "[object String]") {
        if (state.tag !== "?") {
          writeScalar(state, state.dump, level, iskey, inblock);
        }
      } else if (type2 === "[object Undefined]") {
        return false;
      } else {
        if (state.skipInvalid)
          return false;
        throw new YAMLException2("unacceptable kind of an object to dump " + type2);
      }
      if (state.tag !== null && state.tag !== "?") {
        let tagStr = encodeURI(state.tag[0] === "!" ? state.tag.slice(1) : state.tag).replace(/!/g, "%21");
        if (state.tag[0] === "!") {
          tagStr = "!" + tagStr;
        } else if (tagStr.slice(0, 18) === "tag:yaml.org,2002:") {
          tagStr = "!!" + tagStr.slice(18);
        } else {
          tagStr = "!<" + tagStr + ">";
        }
        state.dump = tagStr + " " + state.dump;
      }
    }
    return true;
  }
  function getDuplicateReferences(object, state) {
    const objects = [];
    const duplicatesIndexes = [];
    inspectNode(object, objects, duplicatesIndexes);
    const length = duplicatesIndexes.length;
    for (let index = 0;index < length; index += 1) {
      state.duplicates.push(objects[duplicatesIndexes[index]]);
    }
    state.usedDuplicates = new Array(length);
  }
  function inspectNode(object, objects, duplicatesIndexes) {
    if (object !== null && typeof object === "object") {
      const index = objects.indexOf(object);
      if (index !== -1) {
        if (duplicatesIndexes.indexOf(index) === -1) {
          duplicatesIndexes.push(index);
        }
      } else {
        objects.push(object);
        if (Array.isArray(object)) {
          for (let i = 0, length = object.length;i < length; i += 1) {
            inspectNode(object[i], objects, duplicatesIndexes);
          }
        } else {
          const objectKeyList = Object.keys(object);
          for (let i = 0, length = objectKeyList.length;i < length; i += 1) {
            inspectNode(object[objectKeyList[i]], objects, duplicatesIndexes);
          }
        }
      }
    }
  }
  function dump2(input, options) {
    options = options || {};
    const state = new State(options);
    if (!state.noRefs)
      getDuplicateReferences(input, state);
    let value = input;
    if (state.replacer) {
      value = state.replacer.call({ "": value }, "", value);
    }
    if (writeNode(state, 0, value, true, true))
      return state.dump + `
`;
    return "";
  }
  dumper.dump = dump2;
  return dumper;
}
function requireJsYaml() {
  if (hasRequiredJsYaml)
    return jsYaml;
  hasRequiredJsYaml = 1;
  const loader2 = requireLoader();
  const dumper2 = requireDumper();
  function renamed(from, to) {
    return function() {
      throw new Error("Function yaml." + from + " is removed in js-yaml 4. Use yaml." + to + " instead, which is now safe by default.");
    };
  }
  jsYaml.Type = requireType();
  jsYaml.Schema = requireSchema();
  jsYaml.FAILSAFE_SCHEMA = requireFailsafe();
  jsYaml.JSON_SCHEMA = requireJson();
  jsYaml.CORE_SCHEMA = requireCore();
  jsYaml.DEFAULT_SCHEMA = require_default();
  jsYaml.load = loader2.load;
  jsYaml.loadAll = loader2.loadAll;
  jsYaml.dump = dumper2.dump;
  jsYaml.YAMLException = requireException();
  jsYaml.types = {
    binary: requireBinary(),
    float: requireFloat(),
    map: requireMap(),
    null: require_null(),
    pairs: requirePairs(),
    set: requireSet(),
    timestamp: requireTimestamp(),
    bool: requireBool(),
    int: requireInt(),
    merge: requireMerge(),
    omap: requireOmap(),
    seq: requireSeq(),
    str: requireStr()
  };
  jsYaml.safeLoad = renamed("safeLoad", "load");
  jsYaml.safeLoadAll = renamed("safeLoadAll", "loadAll");
  jsYaml.safeDump = renamed("safeDump", "dump");
  return jsYaml;
}
var jsYaml, loader, common2, hasRequiredCommon, exception, hasRequiredException, snippet, hasRequiredSnippet, type, hasRequiredType, schema, hasRequiredSchema, str, hasRequiredStr, seq, hasRequiredSeq, map, hasRequiredMap, failsafe, hasRequiredFailsafe, _null, hasRequired_null, bool, hasRequiredBool, int, hasRequiredInt, float, hasRequiredFloat, json, hasRequiredJson, core, hasRequiredCore, timestamp, hasRequiredTimestamp, merge, hasRequiredMerge, binary, hasRequiredBinary, omap, hasRequiredOmap, pairs, hasRequiredPairs, set, hasRequiredSet, _default, hasRequired_default, hasRequiredLoader, dumper, hasRequiredDumper, hasRequiredJsYaml, jsYamlExports, yaml, Type, Schema, FAILSAFE_SCHEMA, JSON_SCHEMA, CORE_SCHEMA, DEFAULT_SCHEMA, load, loadAll, dump, YAMLException, types2, safeLoad, safeLoadAll, safeDump;
var init_js_yaml = __esm(() => {
  jsYaml = {};
  loader = {};
  common2 = {};
  dumper = {};
  jsYamlExports = requireJsYaml();
  yaml = /* @__PURE__ */ getDefaultExportFromCjs(jsYamlExports);
  ({
    Type,
    Schema,
    FAILSAFE_SCHEMA,
    JSON_SCHEMA,
    CORE_SCHEMA,
    DEFAULT_SCHEMA,
    load,
    loadAll,
    dump,
    YAMLException,
    types: types2,
    safeLoad,
    safeLoadAll,
    safeDump
  } = yaml);
});

// src/apps/native-fips-runtime.ts
import { access, readFile } from "fs/promises";
import { constants } from "fs";
function safeMessage(input) {
  return input.replace(/nsec1[023456789acdefghjklmnpqrstuvwxyz]+/gi, "[redacted-fips-secret]").replace(/\b[0-9a-f]{64}\b/gi, "[redacted-secret]").trim().slice(0, 300);
}
async function defaultRunner(argv) {
  const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ]);
  return { exitCode, stdout, stderr };
}
function configIsCompatible(text) {
  let value;
  try {
    value = load(text);
  } catch {
    return false;
  }
  if (!value || typeof value !== "object")
    return false;
  const root = value;
  return root.schema === 2 && root.fipsVersion === FIPS_NATIVE_VERSION && root.rendezvousApp === FIPS_RENDEZVOUS_APP && root.nostrShareLocalCandidates === true && root.lanEnabled === true && root.lanScope === FIPS_RENDEZVOUS_APP && root.tunEnabled === true && root.dnsEnabled === true && root.udpAdvertiseOnNostr === true && root.udpAcceptConnections === true && root.udpOutboundOnly === false && root.bootstrapPeerNpub === FIPS_BOOTSTRAP_NPUB && root.bootstrapPeerAddress === FIPS_BOOTSTRAP_ADDRESS;
}
function parseDescriptor(stdout) {
  try {
    const parsed = JSON.parse(stdout);
    const data = parsed.data && typeof parsed.data === "object" ? parsed.data : parsed;
    if (String(data.state ?? "").toLowerCase() !== "running" || String(data.tun_state ?? "").toLowerCase() !== "active" || data.persistent !== true)
      return null;
    if (typeof data.npub !== "string" || typeof data.ipv6_addr !== "string")
      return null;
    return { nodeNpub: data.npub, meshAddress: data.ipv6_addr };
  } catch {
    return null;
  }
}
async function inspectNativeFipsRuntime(options = {}) {
  const configPath = options.configPath ?? FIPS_NATIVE_CONFIG_PATH;
  const attestationPath = options.attestationPath ?? FIPS_NATIVE_ATTESTATION_PATH;
  const fipsctlPath = options.fipsctlPath ?? FIPS_NATIVE_CTL_PATH;
  const controlSocketPath = options.controlSocketPath ?? FIPS_NATIVE_CONTROL_SOCKET;
  const run = options.run ?? defaultRunner;
  const readText = options.readText ?? ((path) => readFile(path, "utf8"));
  const canExecute = options.canExecute ?? (async (path) => {
    try {
      await access(path, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
  const base = {
    installed: false,
    launchdLoaded: false,
    configured: false,
    ready: false,
    version: null,
    descriptor: null,
    error: null
  };
  if (!await canExecute(fipsctlPath)) {
    return { ...base, error: "Native FIPS is not installed; run `bun clis/fips.ts install` from the Autopilot checkout" };
  }
  base.installed = true;
  const version = await run([fipsctlPath, "--version"]);
  base.version = version.exitCode === 0 ? version.stdout.trim() : null;
  if (version.exitCode !== 0 || !base.version?.includes(FIPS_NATIVE_VERSION)) {
    return { ...base, error: `Native FIPS ${FIPS_NATIVE_VERSION} is required${base.version ? `; installed: ${safeMessage(base.version)}` : ""}` };
  }
  const launchd = await run(["/bin/launchctl", "print", FIPS_NATIVE_LAUNCHD_LABEL]);
  if (launchd.exitCode !== 0) {
    return { ...base, error: "FIPS launch daemon is not loaded; run the explicit install/repair command" };
  }
  base.launchdLoaded = true;
  try {
    base.configured = configIsCompatible(await readText(attestationPath));
  } catch {
    base.configured = false;
  }
  if (!base.configured) {
    return { ...base, error: `FIPS config attestation ${attestationPath} is missing or incompatible with ${configPath}; expected ${FIPS_RENDEZVOUS_APP} with same-LAN candidates and authenticated bootstrap, run the explicit install/repair command` };
  }
  const status = await run([fipsctlPath, "--socket", controlSocketPath, "show", "status"]);
  if (status.exitCode !== 0) {
    const detail = safeMessage(status.stderr);
    return { ...base, error: `FIPS daemon is not ready${detail ? `: ${detail}` : ""}` };
  }
  base.descriptor = parseDescriptor(status.stdout);
  if (!base.descriptor) {
    return { ...base, error: "FIPS daemon is not ready: status must report running state, active TUN, persistent identity, public npub, and mesh IPv6 address" };
  }
  base.ready = true;
  return base;
}
var FIPS_NATIVE_VERSION = "0.5.0", FIPS_NATIVE_CONFIG_PATH = "/usr/local/etc/fips/fips.yaml", FIPS_NATIVE_ATTESTATION_PATH = "/usr/local/etc/fips/wingman-poc-runtime.json", FIPS_NATIVE_CTL_PATH = "/usr/local/bin/fipsctl", FIPS_NATIVE_CONTROL_SOCKET = "/var/run/fips/control.sock", FIPS_NATIVE_LAUNCHD_LABEL = "system/com.fips.daemon", FIPS_RENDEZVOUS_APP = "wingman-fips-poc-v1", FIPS_BOOTSTRAP_NPUB = "npub1qmc3cvfz0yu2hx96nq3gp55zdan2qclealn7xshgr448d3nh6lks7zel98", FIPS_BOOTSTRAP_ADDRESS = "217.77.8.91:2121";
var init_native_fips_runtime = __esm(() => {
  init_js_yaml();
});

// src/apps/native-fips-request.ts
import { request as httpRequest } from "http";
import { isIP } from "net";
import { Readable } from "stream";
async function control(args, signal) {
  const proc = Bun.spawn([Bun.env.FIPSCTL_PATH?.trim() || FIPS_NATIVE_CTL_PATH, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    signal
  });
  const [output, , code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0)
    throw new Error(`Native FIPS ${args[0]} failed (${code})`);
  return output.trim();
}
async function resolveNativeFipsDestination(endpoint, signal) {
  const { nodeNpub } = parseTowerFipsEndpoint(endpoint);
  signal.throwIfAborted();
  if (process.platform === "darwin") {
    const status = await inspectNativeFipsRuntime({
      fipsctlPath: Bun.env.FIPSCTL_PATH,
      controlSocketPath: Bun.env.FIPS_CONTROL_SOCKET,
      run: async (argv) => {
        signal.throwIfAborted();
        const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "pipe", signal });
        const [stdout, stderr, exitCode] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited
        ]);
        signal.throwIfAborted();
        return { stdout, stderr, exitCode };
      }
    });
    if (!status.ready)
      throw new Error(status.error ?? "Native FIPS is unavailable");
  } else {
    const raw = await control(["--socket", Bun.env.FIPS_CONTROL_SOCKET?.trim() || "/app/data/fips/control.sock", "show", "status"], signal);
    const result = JSON.parse(raw);
    const status = result.data ?? result;
    if (status.state !== "running" || status.tun_state !== "active" || status.persistent !== true) {
      throw new Error("Native FIPS requires a running daemon, active TUN and persistent identity");
    }
  }
  const address = await control(["address", nodeNpub], signal);
  if (isIP(address) !== 6 || !address.startsWith("fd"))
    throw new Error("Native FIPS returned an invalid mesh address");
  return address;
}
function requestNativeFips(url, address, init = {}) {
  const headers = new Headers(init.headers);
  if (headers.has("host") && headers.get("host") !== url.host)
    throw new Error("FIPS Host differs from approved destination");
  headers.set("host", url.host);
  const signal = init.signal ?? undefined;
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const req = httpRequest({
      hostname: address,
      port: Number(url.port),
      method: init.method ?? "GET",
      path: url.pathname + url.search,
      headers: Object.fromEntries(headers),
      signal,
      agent: false
    }, (incoming) => {
      const responseHeaders = new Headers;
      for (let i = 0;i < incoming.rawHeaders.length; i += 2) {
        responseHeaders.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
      }
      const status = incoming.statusCode ?? 502;
      if (status >= 300 && status < 400 && status !== 304) {
        incoming.destroy();
        reject(new Error("Tower FIPS redirects are forbidden"));
        return;
      }
      const noBody = init.method === "HEAD" || [204, 205, 304].includes(status);
      if (noBody)
        incoming.resume();
      resolve(new Response(noBody ? null : Readable.toWeb(incoming), {
        status,
        statusText: incoming.statusMessage,
        headers: responseHeaders
      }));
    });
    req.once("error", reject);
    (async () => {
      if (init.body != null) {
        const bytes = new Uint8Array(await new Response(init.body).arrayBuffer());
        signal?.throwIfAborted();
        req.end(bytes);
      } else
        req.end();
    })().catch((error) => {
      req.destroy(error);
      reject(error);
    });
  });
}
var init_native_fips_request = __esm(() => {
  init_tower_transport_config();
  init_native_fips_runtime();
});

// src/agent-chat/tower-transport.ts
class TowerTransport {
  logicalEndpoint;
  config;
  dependencies;
  diagnostics;
  generation = new AbortController;
  verified = null;
  verification = null;
  reconnectAttempts = 0;
  retryAt = 0;
  retryError = null;
  constructor(logicalEndpoint, config, dependencies = {}) {
    this.logicalEndpoint = logicalEndpoint;
    this.config = config;
    this.dependencies = dependencies;
    this.diagnostics = {
      selectedTransport: config.mode,
      effectiveTransport: null,
      verifiedServiceNpub: null,
      lastSuccessfulRequestAt: null,
      lastSuccessfulEventAt: null,
      lastError: null,
      reconnectState: "idle",
      counters: { https: { requests: 0, errors: 0 }, fips: { requests: 0, errors: 0 } }
    };
  }
  close() {
    this.generation.abort(new Error("Tower transport selection changed"));
    this.verified = null;
    this.retryAt = 0;
    this.retryError = null;
  }
  target(input) {
    const url = new URL(input);
    const allowed = [this.logicalEndpoint, this.config.httpsEndpoint, this.config.fipsEndpoint].filter((entry) => Boolean(entry)).map((entry) => new URL(entry).origin);
    if (!allowed.includes(url.origin) || url.username || url.password || url.hash) {
      throw new Error("Tower destination is outside the approved connection");
    }
    const endpoint = new URL(effectiveTowerEndpoint(this.config));
    url.protocol = endpoint.protocol;
    url.host = endpoint.host;
    return url;
  }
  async prepare(input, signal) {
    const url = this.target(input);
    this.generation.signal.throwIfAborted();
    if (this.config.mode === "fips")
      await this.verify(signal);
    return url;
  }
  event() {
    this.diagnostics.lastSuccessfulEventAt = new Date().toISOString();
    this.diagnostics.reconnectState = "connected";
  }
  failure(error) {
    this.diagnostics.counters[this.config.mode].errors += 1;
    this.diagnostics.effectiveTransport = null;
    this.diagnostics.reconnectState = "error";
    this.diagnostics.lastError = error instanceof Error ? error.message.slice(0, 240) : "Tower transport failed";
  }
  async verify(signal) {
    this.generation.signal.throwIfAborted();
    signal?.throwIfAborted();
    if (this.verified && this.verified.expires > Date.now())
      return this.verified.address;
    if (this.verification)
      return waitForVerification(this.verification, signal);
    const now = (this.dependencies.now ?? Date.now)();
    if (this.retryError && now < this.retryAt) {
      throw Object.assign(new Error(`Tower FIPS reconnect is backed off until ${new Date(this.retryAt).toISOString()}: ${this.retryError.message}`), { cause: this.retryError, retryAt: this.retryAt });
    }
    const controller = new AbortController;
    const timeout = setTimeout(() => controller.abort(new DOMException("Tower mesh verification timed out", "TimeoutError")), this.dependencies.timeoutMs ?? 30000);
    const bounded = AbortSignal.any([this.generation.signal, controller.signal]);
    const check = async () => {
      this.diagnostics.reconnectState = "connecting";
      const endpoint = effectiveTowerEndpoint(this.config);
      const address = await (this.dependencies.resolveMesh ?? resolveNativeFipsDestination)(endpoint, bounded);
      bounded.throwIfAborted();
      this.diagnostics.counters.fips.requests += 1;
      const response = await (this.dependencies.requestMesh ?? requestNativeFips)(new URL("/health", endpoint), address, { signal: bounded });
      if (!response.ok)
        throw new Error(`Tower mesh health failed (${response.status})`);
      const health = await response.json();
      if (health.service_npub !== this.config.expectedServiceNpub)
        throw new Error("Tower service identity mismatch on approved mesh endpoint");
      bounded.throwIfAborted();
      this.verified = { address, expires: Date.now() + 30000 };
      this.reconnectAttempts = 0;
      this.retryAt = 0;
      this.retryError = null;
      this.diagnostics.verifiedServiceNpub = health.service_npub;
      return address;
    };
    const pending = waitForVerification(check(), bounded).catch((error) => {
      this.verified = null;
      this.diagnostics.verifiedServiceNpub = null;
      const reconnectBaseDelayMs = this.dependencies.reconnectBaseDelayMs ?? 1000;
      const reconnectMaxDelayMs = this.dependencies.reconnectMaxDelayMs ?? 60000;
      const delay = Math.min(reconnectBaseDelayMs * 2 ** this.reconnectAttempts, reconnectMaxDelayMs);
      this.reconnectAttempts += 1;
      this.retryAt = (this.dependencies.now ?? Date.now)() + delay;
      this.retryError = error instanceof Error ? error : new Error(String(error));
      this.failure(error);
      throw error;
    });
    this.verification = pending;
    pending.finally(() => {
      clearTimeout(timeout);
      if (this.verification === pending)
        this.verification = null;
    }).catch(() => {});
    return waitForVerification(pending, signal);
  }
  async fetch(input, init = {}) {
    const url = await this.prepare(input, init.signal);
    const stream = new Headers(init.headers).get("accept")?.includes("text/event-stream");
    const controller = new AbortController;
    let timeout = setTimeout(() => controller.abort(new Error("Tower request timed out")), this.dependencies.timeoutMs ?? 30000);
    const signal = AbortSignal.any([this.generation.signal, controller.signal, ...init.signal ? [init.signal] : []]);
    this.diagnostics.counters[this.config.mode].requests += 1;
    try {
      const response = this.config.mode === "fips" ? await (this.dependencies.requestMesh ?? requestNativeFips)(url, await this.verify(signal), { ...init, signal }) : await (this.dependencies.fetch ?? fetch)(url, { ...init, signal, redirect: "manual" });
      if (response.status >= 300 && response.status < 400 && response.status !== 304) {
        await response.body?.cancel();
        throw new Error("Tower redirects are forbidden");
      }
      if (!response.ok)
        this.failure(new Error(`Tower request failed (${response.status})`));
      else {
        this.diagnostics.effectiveTransport = this.config.mode;
        this.diagnostics.lastSuccessfulRequestAt = new Date().toISOString();
        this.diagnostics.lastError = null;
        this.diagnostics.reconnectState = "connected";
      }
      const refreshStreamDeadline = () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => controller.abort(new Error("Tower event stream heartbeat timed out")), this.dependencies.streamIdleTimeoutMs ?? 45000);
      };
      if (stream)
        refreshStreamDeadline();
      if (!response.body)
        clearTimeout(timeout);
      if (!response.body)
        return response;
      const reader = response.body.getReader();
      const body = new ReadableStream({
        pull: async (output) => {
          try {
            const chunk = await reader.read();
            if (chunk.done) {
              clearTimeout(timeout);
              output.close();
            } else {
              if (stream)
                refreshStreamDeadline();
              output.enqueue(chunk.value);
            }
          } catch (error) {
            clearTimeout(timeout);
            this.failure(error);
            output.error(error);
          }
        },
        cancel: async (reason) => {
          clearTimeout(timeout);
          controller.abort(reason);
          await reader.cancel(reason);
        }
      });
      return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
    } catch (error) {
      clearTimeout(timeout);
      this.failure(error);
      throw error;
    }
  }
}
function waitForVerification(pending, signal) {
  if (!signal)
    return pending;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
var init_tower_transport = __esm(() => {
  init_native_fips_request();
  init_tower_transport_config();
});

// src/storage/database-path.ts
var databaseFile;
var init_database_path = __esm(() => {
  databaseFile = new URL("../../data/wingman.db", import.meta.url).pathname;
});

// src/agents/acp-permission-policy.ts
function parseAcpPermissionPolicy(value) {
  if (typeof value !== "string")
    return null;
  const normalized = value.trim().toLowerCase();
  return ACP_PERMISSION_POLICIES.includes(normalized) ? normalized : null;
}
var ACP_PERMISSION_POLICIES;
var init_acp_permission_policy = __esm(() => {
  ACP_PERMISSION_POLICIES = ["auto_approve", "ask"];
});

// src/sessions/session-metadata.ts
function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}
function normaliseNativeAgentSession(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return;
  }
  const record = value;
  const agent = typeof record.agent === "string" ? record.agent.trim().toLowerCase() : "";
  const sessionId = typeof record.sessionId === "string" ? record.sessionId.trim() : "";
  const workingDirectory = typeof record.workingDirectory === "string" ? record.workingDirectory.trim() : "";
  const capturedAtRaw = typeof record.capturedAt === "string" ? record.capturedAt.trim() : "";
  const capturedTimestamp = Date.parse(capturedAtRaw);
  const sourceRaw = typeof record.source === "string" ? record.source.trim() : "";
  const source = NATIVE_AGENT_SESSION_SOURCES.has(sourceRaw) ? sourceRaw : "manual";
  if (!agent || !sessionId || !workingDirectory) {
    return;
  }
  return {
    agent,
    sessionId,
    workingDirectory,
    capturedAt: Number.isFinite(capturedTimestamp) ? new Date(capturedTimestamp).toISOString() : new Date().toISOString(),
    source
  };
}
function normaliseFreshAppBinding(value) {
  if (value === undefined)
    return;
  if (!value || value.profile !== "fresh_app" || !value.connectionId || !value.workspaceId || !value.origin || !value.signerNpub || !value.serviceNpub || !value.appNpub || !/^[1-9][0-9]*$/.test(value.manifestVersion) || !/^[a-f0-9]{64}$/.test(value.manifestSha256))
    throw new Error("Invalid fresh app session binding");
  return { ...value };
}
var SESSION_METADATA_NEXT_ACTIONS, SESSION_METADATA_BINDING_TYPES, DEFAULT_SESSION_METADATA, AGENT_TRANSPORTS, normaliseSessionTags = (value) => {
  const rawValues = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,\s]+/) : [];
  const tags = [];
  const seen = new Set;
  for (const rawValue of rawValues) {
    if (typeof rawValue !== "string")
      continue;
    const tag = rawValue.trim().toLowerCase().replace(/[_\s]+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
    if (!tag || seen.has(tag))
      continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= 16)
      break;
  }
  return tags.length > 0 ? tags : undefined;
}, normaliseSessionMetadata = (metadata) => {
  const nativeAgentSession = normaliseNativeAgentSession(metadata?.nativeAgentSession);
  const resumedFromWingmanSessionId = typeof metadata?.resumedFromWingmanSessionId === "string" ? metadata.resumedFromWingmanSessionId.trim() : "";
  const branchedFromWingmanSessionId = typeof metadata?.branchedFromWingmanSessionId === "string" ? metadata.branchedFromWingmanSessionId.trim() : "";
  const branchConversationMode = metadata?.branchConversationMode === "recent" || metadata?.branchConversationMode === "full" ? metadata.branchConversationMode : undefined;
  const branchConversationMessageCount = typeof metadata?.branchConversationMessageCount === "number" && Number.isFinite(metadata.branchConversationMessageCount) && metadata.branchConversationMessageCount > 0 ? Math.floor(metadata.branchConversationMessageCount) : undefined;
  const role = typeof metadata?.role === "string" ? metadata.role.trim() : "";
  const project = typeof metadata?.project === "string" ? metadata.project.trim() : "";
  const goal = typeof metadata?.goal === "string" ? metadata.goal.trim() : "";
  const nextActionValue = typeof metadata?.nextAction === "string" ? metadata.nextAction.trim().toLowerCase() : "";
  const nextAction = SESSION_METADATA_NEXT_ACTIONS.includes(nextActionValue) ? nextActionValue : undefined;
  const nextActionPayload = typeof metadata?.nextActionPayload === "string" ? metadata.nextActionPayload.trim() : "";
  const nextActionTemplate = typeof metadata?.nextActionTemplate === "string" ? metadata.nextActionTemplate.trim() : "";
  const sessionGeneration = Number(metadata?.sessionGeneration);
  const explicitlyClosedAtValue = cleanString(metadata?.explicitlyClosedAt);
  const explicitlyClosedAtTimestamp = Date.parse(explicitlyClosedAtValue);
  const retryAttempt = Number(metadata?.retryAttempt);
  const bindingTypeValue = typeof metadata?.bindingType === "string" ? metadata.bindingType.trim().toLowerCase() : "";
  const bindingType = SESSION_METADATA_BINDING_TYPES.includes(bindingTypeValue) ? bindingTypeValue : undefined;
  const bindingId = typeof metadata?.bindingId === "string" ? metadata.bindingId.trim() : "";
  const flowId = typeof metadata?.flowId === "string" ? metadata.flowId.trim() : "";
  const flowRunId = typeof metadata?.flowRunId === "string" ? metadata.flowRunId.trim() : "";
  const pipelineRunId = cleanString(metadata?.pipelineRunId);
  const pipelineDefinitionId = cleanString(metadata?.pipelineDefinitionId);
  const pipelineDefinitionPath = cleanString(metadata?.pipelineDefinitionPath);
  const routerRunId = typeof metadata?.routerRunId === "string" ? metadata.routerRunId.trim() : "";
  const routedBy = typeof metadata?.routedBy === "string" ? metadata.routedBy.trim() : "";
  const agentProfileId = typeof metadata?.agentProfileId === "string" ? metadata.agentProfileId.trim() : "";
  const agentChatAgentId = typeof metadata?.agentChatAgentId === "string" ? metadata.agentChatAgentId.trim() : "";
  const agentChatBotNpub = typeof metadata?.agentChatBotNpub === "string" ? metadata.agentChatBotNpub.trim() : "";
  const ownerNpub = typeof metadata?.ownerNpub === "string" ? metadata.ownerNpub.trim() : "";
  const createdByNpub = typeof metadata?.createdByNpub === "string" ? metadata.createdByNpub.trim() : "";
  const lastManagedByNpub = typeof metadata?.lastManagedByNpub === "string" ? metadata.lastManagedByNpub.trim() : "";
  const chargeToNpub = typeof metadata?.chargeToNpub === "string" ? metadata.chargeToNpub.trim() : "";
  const delegateRelationshipId = typeof metadata?.delegateRelationshipId === "string" ? metadata.delegateRelationshipId.trim() : "";
  const wappActivityInstallationId = cleanString(metadata?.wappActivityInstallationId);
  const pinnedFiles = Array.isArray(metadata?.pinnedFiles) ? metadata.pinnedFiles.map((value) => typeof value === "string" ? value.trim() : "").filter((value, index, values) => value.length > 0 && values.indexOf(value) === index).slice(0, 20) : undefined;
  const taskIds = Array.isArray(metadata?.taskIds) ? metadata.taskIds.map((value) => typeof value === "string" ? value.trim() : "").filter((value) => value.length > 0) : undefined;
  const tags = normaliseSessionTags(metadata?.tags);
  const resolvedSkillRevisions = Array.isArray(metadata?.resolvedSkillRevisions) ? metadata.resolvedSkillRevisions.flatMap((value) => {
    if (!value || typeof value !== "object")
      return [];
    const record = value;
    const skillId = cleanString(record.skillId);
    const revisionId = cleanString(record.revisionId);
    const digest = cleanString(record.digest);
    return skillId && revisionId && /^[a-f0-9]{64}$/.test(digest) ? [{ skillId, revisionId, digest }] : [];
  }) : undefined;
  return {
    modelProvider: metadata?.modelProvider === "tinfoil" ? "tinfoil" : undefined,
    modelProviderWorkspaceId: cleanString(metadata?.modelProviderWorkspaceId) || undefined,
    AGENT: Boolean(metadata?.AGENT),
    billingMode: metadata?.billingMode === "credits" ? "credits" : "subscription",
    agentTransport: typeof metadata?.agentTransport === "string" && AGENT_TRANSPORTS.has(metadata.agentTransport) ? metadata.agentTransport : undefined,
    acpPermissionPolicy: parseAcpPermissionPolicy(metadata?.acpPermissionPolicy) ?? undefined,
    providerApprovalPolicy: metadata?.providerApprovalPolicy === "always" || metadata?.providerApprovalPolicy === "manual" ? metadata.providerApprovalPolicy : undefined,
    nativeAgentSession,
    resumedFromWingmanSessionId: resumedFromWingmanSessionId || undefined,
    branchedFromWingmanSessionId: branchedFromWingmanSessionId || undefined,
    branchConversationMode,
    branchConversationMessageCount,
    role: role || undefined,
    project: project || undefined,
    goal: goal || undefined,
    nextAction,
    nextActionPayload: nextActionPayload || undefined,
    nextActionTemplate: nextActionTemplate || undefined,
    ambulandoFreshBinding: normaliseFreshAppBinding(metadata?.ambulandoFreshBinding),
    ambulandoIntentKey: cleanString(metadata?.ambulandoIntentKey) || undefined,
    ambulandoSourceMentionId: cleanString(metadata?.ambulandoSourceMentionId) || undefined,
    sessionClass: metadata?.sessionClass === "flightdeck_chat" ? metadata.sessionClass : undefined,
    flightdeckSubscriptionId: cleanString(metadata?.flightdeckSubscriptionId) || undefined,
    flightdeckBackendConnectionId: cleanString(metadata?.flightdeckBackendConnectionId) || undefined,
    flightdeckTowerServiceNpub: cleanString(metadata?.flightdeckTowerServiceNpub) || undefined,
    flightdeckWorkspaceId: cleanString(metadata?.flightdeckWorkspaceId) || undefined,
    flightdeckScopeId: cleanString(metadata?.flightdeckScopeId) || undefined,
    flightdeckChannelId: cleanString(metadata?.flightdeckChannelId) || undefined,
    flightdeckThreadId: cleanString(metadata?.flightdeckThreadId) || undefined,
    flightdeckAgentNpub: cleanString(metadata?.flightdeckAgentNpub) || undefined,
    flightdeckRoutingKey: cleanString(metadata?.flightdeckRoutingKey) || undefined,
    flightdeckDeliveryMode: metadata?.flightdeckDeliveryMode === "agent_inbox" ? "agent_inbox" : undefined,
    sessionGeneration: Number.isFinite(sessionGeneration) && sessionGeneration > 0 ? Math.floor(sessionGeneration) : undefined,
    explicitlyClosedAt: Number.isFinite(explicitlyClosedAtTimestamp) ? new Date(explicitlyClosedAtTimestamp).toISOString() : undefined,
    bindingType,
    bindingId: bindingId || undefined,
    executionProfile: metadata?.executionProfile === "scoped-interview" ? "scoped-interview" : undefined,
    nativeProjectTools: role === "completed-turn" && metadata?.nativeProjectTools === true ? true : undefined,
    flowId: flowId || undefined,
    flowRunId: flowRunId || undefined,
    pipelineRunId: pipelineRunId || undefined,
    pipelineDefinitionId: pipelineDefinitionId || undefined,
    pipelineDefinitionPath: pipelineDefinitionPath || (metadata?.pipelineDefinitionPath === null ? null : undefined),
    retryAttempt: Number.isFinite(retryAttempt) && retryAttempt > 0 ? Math.floor(retryAttempt) : undefined,
    taskIds: taskIds?.length ? taskIds : undefined,
    tags,
    routerRunId: routerRunId || undefined,
    autoStop: Boolean(metadata?.autoStop),
    routedBy: routedBy || undefined,
    agentProfileId: agentProfileId || undefined,
    agentChatAgentId: agentChatAgentId || undefined,
    agentChatBotNpub: agentChatBotNpub || undefined,
    ownerNpub: ownerNpub || undefined,
    createdByNpub: createdByNpub || undefined,
    lastManagedByNpub: lastManagedByNpub || undefined,
    chargeToNpub: chargeToNpub || undefined,
    delegateRelationshipId: delegateRelationshipId || undefined,
    wappActivityInstallationId: wappActivityInstallationId || undefined,
    pinnedFiles: pinnedFiles?.length ? pinnedFiles : undefined,
    speechGenerateAudio: Boolean(metadata?.speechGenerateAudio),
    speechAlwaysRead: Boolean(metadata?.speechAlwaysRead),
    resolvedSkillRevisions: resolvedSkillRevisions?.length ? resolvedSkillRevisions : undefined
  };
}, NATIVE_AGENT_SESSION_SOURCES, LEGACY_AGENT_ORIGIN_TYPES;
var init_session_metadata = __esm(() => {
  init_acp_permission_policy();
  SESSION_METADATA_NEXT_ACTIONS = [
    "none",
    "reflect",
    "stop",
    "restart"
  ];
  SESSION_METADATA_BINDING_TYPES = [
    "thread",
    "task",
    "document",
    "flow_run"
  ];
  DEFAULT_SESSION_METADATA = Object.freeze({
    AGENT: false,
    billingMode: "subscription"
  });
  AGENT_TRANSPORTS = new Set([
    "agentapi",
    "antigravity-acp",
    "codex-acp",
    "codex-sdk",
    "claude-sdk",
    "goose-acp",
    "maple-acp",
    "deepseek-acp",
    "opencode-sdk",
    "pi-acp",
    "pi-native"
  ]);
  NATIVE_AGENT_SESSION_SOURCES = new Set([
    "preallocated",
    "adapter",
    "agentapi",
    "manual"
  ]);
  LEGACY_AGENT_ORIGIN_TYPES = new Set([
    "scheduler",
    "nostr",
    "mg-task",
    "file-watcher",
    "agent-session"
  ]);
});

// src/sessions/session-output-timestamp.ts
function isSessionOutputRole(role) {
  return OUTPUT_ROLES.has(role.trim().toLowerCase());
}
function resolveLastSessionOutputAt(messages) {
  let latestTimestamp = Number.NEGATIVE_INFINITY;
  for (const message of messages) {
    if (!isSessionOutputRole(message.role))
      continue;
    const timestamp = Date.parse(message.createdAt);
    if (Number.isFinite(timestamp) && timestamp > latestTimestamp) {
      latestTimestamp = timestamp;
    }
  }
  return Number.isFinite(latestTimestamp) ? new Date(latestTimestamp).toISOString() : null;
}
var OUTPUT_ROLES;
var init_session_output_timestamp = __esm(() => {
  OUTPUT_ROLES = new Set(["assistant", "agent", "agent-working"]);
});

// src/storage/message-store.ts
import { randomUUID as randomUUID2 } from "crypto";
import { mkdirSync } from "fs";
import { dirname } from "path";
import { Database } from "bun:sqlite";

class MessageStore {
  db;
  insertSession;
  deleteSession;
  listSessionsStmt;
  clearMessages;
  insertMessage;
  listMessages;
  countMessages;
  updateLastOutputAt;
  upsertMessageSpeechAttachment;
  getMessageSpeechAttachmentStmt;
  constructor(filePath) {
    mkdirSync(dirname(filePath), { recursive: true });
    this.db = new Database(filePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.initialise();
    this.ensureMetadataColumn();
    this.insertSession = this.prepareInsertSession();
    this.deleteSession = this.prepareDeleteSession();
    this.listSessionsStmt = this.prepareListSessions();
    this.clearMessages = this.prepareClearMessages();
    this.insertMessage = this.prepareInsertMessage();
    this.listMessages = this.prepareListMessages();
    this.countMessages = this.prepareCountMessages();
    this.updateLastOutputAt = this.prepareUpdateLastOutputAt();
    this.upsertMessageSpeechAttachment = this.prepareUpsertMessageSpeechAttachment();
    this.getMessageSpeechAttachmentStmt = this.prepareGetMessageSpeechAttachment();
  }
  recordSession(session) {
    this.insertSession.run(session.id, session.agent, session.startedAt, session.name ?? null, session.npub ?? null, typeof session.port === "number" ? session.port : null, typeof session.pid === "number" ? session.pid : null, session.pm2Name ?? null, session.tmuxSession ?? null, session.tmuxWindow ?? null, session.logsDir ?? null, session.workingDirectory ?? null, Array.isArray(session.command) ? JSON.stringify(session.command) : null, session.runtimeStatus ?? null, session.origin ? JSON.stringify(session.origin) : null, session.model ?? null, session.targetFile ?? null, typeof session.tabOrder === "number" && Number.isFinite(session.tabOrder) ? Math.max(1, Math.floor(session.tabOrder)) : null, session.metadata?.AGENT ? 1 : 0, session.metadata?.billingMode === "credits" ? "credits" : "subscription", session.metadata ? JSON.stringify(session.metadata) : null);
  }
  removeSession(sessionId) {
    this.deleteSession.run(sessionId);
  }
  markSessionsRuntimeStatus(sessionIds, runtimeStatus) {
    const ids = [...new Set(sessionIds.map((id) => id.trim()).filter(Boolean))];
    if (ids.length === 0)
      return 0;
    const update = this.db.prepare("UPDATE sessions SET runtime_status = ?1 WHERE id = ?2");
    const tx = this.db.transaction(() => {
      for (const id of ids) {
        update.run(runtimeStatus, id);
      }
    });
    tx();
    return ids.length;
  }
  replaceMessages(sessionId, messages) {
    const lastUpdatedAt = resolveLastSessionOutputAt(messages);
    const tx = this.db.transaction(() => {
      const usesStableIdentity = messages.length > 0 && messages.every((message) => Boolean(message.messageId?.trim()));
      if (!usesStableIdentity)
        this.clearMessages.run(sessionId);
      for (const message of messages) {
        const role = message.role?.trim() ?? "";
        const content = message.content?.trim() ?? "";
        if (!content) {
          continue;
        }
        const createdAt = message.createdAt ?? new Date().toISOString();
        this.insertMessage.run(randomUUID2(), sessionId, role || "assistant", content, createdAt, message.messageId?.trim() || null, message.turnId?.trim() || null, typeof message.order === "number" && Number.isFinite(message.order) ? message.order : null);
      }
      if (usesStableIdentity) {
        const identities = messages.map((message) => message.messageId.trim());
        const placeholders = identities.map((_, index) => `?${index + 2}`).join(", ");
        this.db.prepare(`DELETE FROM messages WHERE session_id = ?1 AND (message_id IS NULL OR message_id NOT IN (${placeholders}))`).run(sessionId, ...identities);
      }
      this.updateLastOutputAt.run(lastUpdatedAt, sessionId);
    });
    tx();
  }
  changeToken() {
    const external = this.db.query("PRAGMA data_version").get();
    const local = this.db.query("SELECT total_changes() AS changes").get();
    return `${external.data_version}:${local.changes}`;
  }
  copySessionMessages(sourceId, targetId) {
    if (sourceId === targetId)
      return;
    this.db.query(`INSERT INTO messages (id, session_id, role, content, created_at, message_id, turn_id, message_order)
      SELECT lower(hex(randomblob(16))), ?2, role, content, created_at,
        COALESCE(message_id, 'history:' || id), turn_id, message_order FROM messages WHERE session_id=?1
      ORDER BY COALESCE(message_order, 9223372036854775807), julianday(created_at), rowid
      ON CONFLICT(session_id, message_id) WHERE message_id IS NOT NULL DO NOTHING`).run(sourceId, targetId);
  }
  upsertMessages(sessionId, messages) {
    const tx = this.db.transaction(() => {
      for (const message of messages) {
        if (!message.messageId)
          throw new Error("Partial history requires stable message identity");
        this.insertMessage.run(randomUUID2(), sessionId, message.role, message.content, message.createdAt, message.messageId, message.turnId ?? null, message.order ?? null);
      }
      const lastOutput = resolveLastSessionOutputAt(messages);
      if (lastOutput)
        this.updateLastOutputAt.run(lastOutput, sessionId);
    });
    tx();
  }
  messageCreatedAt(sessionId, messageId) {
    const row = this.db.query("SELECT created_at FROM messages WHERE session_id=?1 AND message_id=?2").get(sessionId, messageId);
    return row?.created_at;
  }
  listCurrentTurnMessages(sessionId, turnId) {
    if (turnId) {
      return this.db.query(`SELECT role, content, created_at AS createdAt, message_id AS messageId, turn_id AS turnId
        FROM messages WHERE session_id=?1 AND turn_id=?2 ORDER BY julianday(created_at), rowid`).all(sessionId, turnId);
    }
    const boundary = this.db.query(`SELECT turn_id, created_at, rowid FROM messages WHERE session_id=?1 AND role='user'
      ORDER BY julianday(created_at) DESC, rowid DESC LIMIT 1`).get(sessionId);
    if (!boundary)
      return [];
    if (boundary.turn_id) {
      return this.db.query(`SELECT role, content, created_at AS createdAt, message_id AS messageId, turn_id AS turnId
        FROM messages WHERE session_id=?1 AND turn_id=?2 ORDER BY julianday(created_at), rowid`).all(sessionId, boundary.turn_id);
    }
    return this.db.query(`SELECT role, content, created_at AS createdAt, message_id AS messageId
      FROM messages WHERE session_id=?1 AND (julianday(created_at)>julianday(?2)
        OR (julianday(created_at)=julianday(?2) AND rowid>=?3))
      ORDER BY julianday(created_at), rowid`).all(sessionId, boundary.created_at, boundary.rowid);
  }
  listSessionMessages(sessionId) {
    const rows = this.listMessages.all(sessionId);
    return rows.map((row) => {
      const {
        speechPublicPath,
        speechRelativePath,
        speechMimeType,
        speechVoice,
        speechModel,
        speechSummary,
        speechCreatedAt,
        orderValue,
        ...message
      } = row;
      return {
        ...message,
        order: orderValue,
        speech: speechPublicPath && speechRelativePath && speechMimeType && speechCreatedAt ? {
          publicPath: speechPublicPath,
          relativePath: speechRelativePath,
          mimeType: speechMimeType,
          voice: speechVoice,
          model: speechModel,
          summary: speechSummary,
          createdAt: speechCreatedAt
        } : null
      };
    });
  }
  saveMessageSpeechAttachment(input) {
    const createdAt = new Date().toISOString();
    this.upsertMessageSpeechAttachment.run(input.sessionId, input.messageRole, input.messageCreatedAt, input.publicPath, input.relativePath, input.mimeType, input.voice ?? null, input.model ?? null, input.summary ?? null, createdAt);
    return {
      publicPath: input.publicPath,
      relativePath: input.relativePath,
      mimeType: input.mimeType,
      voice: input.voice ?? null,
      model: input.model ?? null,
      summary: input.summary ?? null,
      createdAt
    };
  }
  getMessageSpeechAttachment(sessionId, messageRole, messageCreatedAt) {
    const row = this.getMessageSpeechAttachmentStmt.get(sessionId, messageRole, messageCreatedAt);
    return row ?? null;
  }
  hasMessages(sessionId) {
    const row = this.countMessages.get(sessionId);
    return Boolean(row?.count && row.count > 0);
  }
  getSession(sessionId) {
    const row = this.db.query(`
      SELECT
        id,
        agent,
        started_at as startedAt,
        name,
        npub,
        port,
        pid,
        pm2_name as pm2Name,
        tmux_session as tmuxSession,
        tmux_window as tmuxWindow,
        logs_dir as logsDir,
        working_directory as workingDirectory,
        command,
        runtime_status as runtimeStatus,
        origin,
        model,
        target_file as targetFile,
        tab_order as tabOrder,
        last_output_at as lastUpdatedAt,
        agent_flag as agentFlag,
        billing_mode as billingMode,
        metadata_json as metadataJson
      FROM sessions
      WHERE id = ?1
    `).get(sessionId);
    if (!row)
      return null;
    return {
      ...row,
      origin: parseStoredOrigin(row.origin),
      metadata: parseStoredMetadata(row.agentFlag, row.billingMode, row.metadataJson)
    };
  }
  listSessions() {
    const rows = this.listSessionsStmt.all();
    return rows.map((row) => ({
      ...row,
      origin: parseStoredOrigin(row.origin),
      metadata: parseStoredMetadata(row.agentFlag, row.billingMode, row.metadataJson)
    }));
  }
  listRehydrationCandidates(maxAgeHours = 24) {
    const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();
    const stmt = this.db.prepare(`
      SELECT
        id,
        agent,
        started_at as startedAt,
        name,
        npub,
        port,
        pid,
        pm2_name as pm2Name,
        tmux_session as tmuxSession,
        tmux_window as tmuxWindow,
        logs_dir as logsDir,
        working_directory as workingDirectory,
        command,
        runtime_status as runtimeStatus,
        origin,
        model,
        target_file as targetFile,
        tab_order as tabOrder,
        last_output_at as lastUpdatedAt,
        agent_flag as agentFlag,
        billing_mode as billingMode,
        metadata_json as metadataJson
      FROM sessions
      WHERE port IS NOT NULL
        AND (pid IS NOT NULL OR (tmux_session IS NOT NULL AND tmux_window IS NOT NULL))
        AND started_at >= ?1
      ORDER BY started_at DESC
    `);
    const rows = stmt.all(cutoff);
    return rows.map((row) => ({
      ...row,
      origin: parseStoredOrigin(row.origin),
      metadata: parseStoredMetadata(row.agentFlag, row.billingMode, row.metadataJson)
    }));
  }
  initialise() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        agent TEXT NOT NULL,
        started_at TEXT NOT NULL,
        name TEXT,
        port INTEGER,
        pid INTEGER,
        pm2_name TEXT,
        tmux_session TEXT,
        tmux_window TEXT,
        logs_dir TEXT,
        working_directory TEXT,
        command TEXT,
        runtime_status TEXT,
        origin TEXT,
        agent_flag INTEGER NOT NULL DEFAULT 0,
        billing_mode TEXT NOT NULL DEFAULT 'subscription'
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL,
        message_id TEXT,
        turn_id TEXT,
        message_order INTEGER,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);

      CREATE TABLE IF NOT EXISTS message_speech_attachments (
        session_id TEXT NOT NULL,
        message_role TEXT NOT NULL,
        message_created_at TEXT NOT NULL,
        public_path TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        voice TEXT,
        model TEXT,
        summary TEXT,
        created_at TEXT NOT NULL,
        PRIMARY KEY (session_id, message_role, message_created_at),
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_message_speech_session
        ON message_speech_attachments(session_id, message_created_at);
    `);
    const sessionColumns = this.db.query("PRAGMA table_info(sessions)").all();
    const ensureColumn = (name, definition) => {
      const exists = sessionColumns.some((column) => column.name === name);
      if (!exists) {
        this.db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${definition}`);
      }
    };
    ensureColumn("name", "TEXT");
    ensureColumn("port", "INTEGER");
    ensureColumn("pid", "INTEGER");
    ensureColumn("pm2_name", "TEXT");
    ensureColumn("tmux_session", "TEXT");
    ensureColumn("tmux_window", "TEXT");
    ensureColumn("logs_dir", "TEXT");
    ensureColumn("working_directory", "TEXT");
    ensureColumn("command", "TEXT");
    ensureColumn("npub", "TEXT");
    ensureColumn("runtime_status", "TEXT");
    ensureColumn("origin", "TEXT");
    ensureColumn("model", "TEXT");
    ensureColumn("target_file", "TEXT");
    ensureColumn("tab_order", "INTEGER");
    ensureColumn("last_output_at", "TEXT");
    ensureColumn("agent_flag", "INTEGER NOT NULL DEFAULT 0");
    ensureColumn("billing_mode", "TEXT NOT NULL DEFAULT 'subscription'");
    ensureColumn("metadata_json", "TEXT");
    const messageColumns = this.db.query("PRAGMA table_info(messages)").all();
    const ensureMessageColumn = (name, definition) => {
      if (!messageColumns.some((column) => column.name === name)) {
        this.db.exec(`ALTER TABLE messages ADD COLUMN ${name} ${definition}`);
      }
    };
    ensureMessageColumn("message_id", "TEXT");
    ensureMessageColumn("turn_id", "TEXT");
    ensureMessageColumn("message_order", "INTEGER");
    this.db.exec("CREATE INDEX IF NOT EXISTS idx_messages_turn ON messages(session_id, turn_id, created_at)");
    this.db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_stable_identity ON messages(session_id, message_id) WHERE message_id IS NOT NULL");
    this.db.exec(`
      UPDATE sessions
      SET last_output_at = (
        SELECT messages.created_at
        FROM messages
        WHERE messages.session_id = sessions.id
          AND lower(messages.role) IN ('assistant', 'agent', 'agent-working')
          AND datetime(messages.created_at) IS NOT NULL
        ORDER BY julianday(messages.created_at) DESC, messages.rowid DESC
        LIMIT 1
      )
      WHERE last_output_at IS NULL
    `);
  }
  ensureMetadataColumn() {
    const sessionColumns = this.db.query("PRAGMA table_info(sessions)").all();
    const hasMetadataColumn = sessionColumns.some((column) => column.name === "metadata_json");
    if (!hasMetadataColumn) {
      this.db.exec("ALTER TABLE sessions ADD COLUMN metadata_json TEXT");
    }
  }
  prepareInsertSession() {
    return this.db.prepare(`INSERT INTO sessions (id, agent, started_at, name, npub, port, pid, pm2_name, tmux_session, tmux_window, logs_dir, working_directory, command, runtime_status, origin, model, target_file, tab_order, agent_flag, billing_mode, metadata_json)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
       ON CONFLICT(id) DO UPDATE SET
         agent = excluded.agent,
         started_at = excluded.started_at,
         name = excluded.name,
         npub = excluded.npub,
         port = excluded.port,
         pid = excluded.pid,
         pm2_name = excluded.pm2_name,
         tmux_session = excluded.tmux_session,
         tmux_window = excluded.tmux_window,
         logs_dir = excluded.logs_dir,
         working_directory = excluded.working_directory,
         command = excluded.command,
         runtime_status = excluded.runtime_status,
         origin = excluded.origin,
         model = excluded.model,
         target_file = excluded.target_file,
         tab_order = COALESCE(excluded.tab_order, sessions.tab_order),
         agent_flag = excluded.agent_flag,
         billing_mode = excluded.billing_mode,
         metadata_json = excluded.metadata_json`);
  }
  prepareDeleteSession() {
    return this.db.prepare(`DELETE FROM sessions WHERE id = ?1`);
  }
  prepareListSessions() {
    return this.db.prepare(`SELECT
         id,
         agent,
         started_at as startedAt,
         name,
         npub,
         port,
         pid,
         pm2_name as pm2Name,
         tmux_session as tmuxSession,
         tmux_window as tmuxWindow,
         logs_dir as logsDir,
         working_directory as workingDirectory,
         command,
         runtime_status as runtimeStatus,
         origin,
         model,
         target_file as targetFile,
         tab_order as tabOrder,
         last_output_at as lastUpdatedAt,
         agent_flag as agentFlag,
         billing_mode as billingMode,
         metadata_json as metadataJson
       FROM sessions`);
  }
  prepareClearMessages() {
    return this.db.prepare(`DELETE FROM messages WHERE session_id = ?1`);
  }
  prepareInsertMessage() {
    return this.db.prepare(`INSERT INTO messages (id, session_id, role, content, created_at, message_id, turn_id, message_order)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT(session_id, message_id) WHERE message_id IS NOT NULL DO UPDATE SET
         role = excluded.role,
         content = excluded.content,
         created_at = excluded.created_at,
         turn_id = excluded.turn_id,
         message_order = excluded.message_order`);
  }
  prepareListMessages() {
    return this.db.prepare(`SELECT
         messages.id,
         messages.session_id as sessionId,
         messages.role,
         messages.content,
         messages.created_at as createdAt,
         messages.message_id as messageId,
         messages.turn_id as turnId,
         messages.message_order as orderValue,
         speech.public_path as speechPublicPath,
         speech.relative_path as speechRelativePath,
         speech.mime_type as speechMimeType,
         speech.voice as speechVoice,
         speech.model as speechModel,
         speech.summary as speechSummary,
         speech.created_at as speechCreatedAt
       FROM messages
       LEFT JOIN message_speech_attachments speech
         ON speech.session_id = messages.session_id
        AND speech.message_role = messages.role
        AND speech.message_created_at = messages.created_at
       WHERE messages.session_id = ?1
       ORDER BY COALESCE(messages.message_order, 9223372036854775807), datetime(messages.created_at), messages.rowid`);
  }
  prepareCountMessages() {
    return this.db.prepare(`SELECT COUNT(1) as count
       FROM messages
       WHERE session_id = ?1`);
  }
  prepareUpdateLastOutputAt() {
    return this.db.prepare(`UPDATE sessions
       SET last_output_at = ?1
       WHERE id = ?2`);
  }
  prepareUpsertMessageSpeechAttachment() {
    return this.db.prepare(`INSERT INTO message_speech_attachments (
         session_id,
         message_role,
         message_created_at,
         public_path,
         relative_path,
         mime_type,
         voice,
         model,
         summary,
         created_at
       )
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
       ON CONFLICT(session_id, message_role, message_created_at) DO UPDATE SET
         public_path = excluded.public_path,
         relative_path = excluded.relative_path,
         mime_type = excluded.mime_type,
         voice = excluded.voice,
         model = excluded.model,
         summary = excluded.summary,
         created_at = excluded.created_at`);
  }
  prepareGetMessageSpeechAttachment() {
    return this.db.prepare(`SELECT
         public_path as publicPath,
         relative_path as relativePath,
         mime_type as mimeType,
         voice,
         model,
         summary,
         created_at as createdAt
       FROM message_speech_attachments
       WHERE session_id = ?1
         AND message_role = ?2
         AND message_created_at = ?3`);
  }
}
var parseStoredOrigin = (value) => {
  if (!value) {
    return null;
  }
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") {
      return null;
    }
    const type = typeof parsed.type === "string" ? parsed.type.trim() : "";
    const id = typeof parsed.id === "string" ? parsed.id.trim() : typeof parsed.id === "number" ? String(parsed.id) : "";
    if (!type || !id) {
      return null;
    }
    const origin = { type, id };
    const url = typeof parsed.url === "string" ? parsed.url.trim() : "";
    const label = typeof parsed.label === "string" ? parsed.label.trim() : "";
    if (url) {
      origin.url = url;
    }
    if (label) {
      origin.label = label;
    }
    return origin;
  } catch {
    return null;
  }
}, parseStoredMetadata = (agentFlag, billingMode, metadataJson) => {
  let parsedMetadata = null;
  if (metadataJson) {
    try {
      parsedMetadata = JSON.parse(metadataJson);
    } catch {
      parsedMetadata = null;
    }
  }
  return normaliseSessionMetadata({
    ...parsedMetadata ?? {},
    AGENT: agentFlag === 1 || agentFlag === true || agentFlag === "1" || agentFlag === "true",
    billingMode: billingMode === "credits" ? "credits" : "subscription"
  });
}, messageStore;
var init_message_store = __esm(() => {
  init_database_path();
  init_session_metadata();
  init_session_output_timestamp();
  init_database_path();
  messageStore = new MessageStore(databaseFile);
});

// src/agent-chat/backend-connection-store.ts
var exports_backend_connection_store = {};
__export(exports_backend_connection_store, {
  backendConnectionStore: () => backendConnectionStore
});
import { randomUUID as randomUUID3 } from "crypto";
import { mkdirSync as mkdirSync2 } from "fs";
import { dirname as dirname2 } from "path";
import { Database as Database2 } from "bun:sqlite";
function parseJsonArray(value) {
  if (!value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === "string" && entry.length > 0) : [];
  } catch {
    return [];
  }
}
function parseJsonValue(value) {
  if (!value) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
function serialiseJsonValue(value) {
  return value == null ? null : JSON.stringify(value);
}
function hasColumn(db, tableName, columnName) {
  const rows = db.query(`PRAGMA table_info(${tableName})`).all();
  return rows.some((row) => row.name === columnName);
}

class BackendConnectionStore {
  db;
  constructor(filePath = DEFAULT_DB_PATH) {
    mkdirSync2(dirname2(filePath), { recursive: true });
    this.db = new Database2(filePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.initialise();
  }
  listForManagerNpub(npub) {
    return this.listWhere("managed_by_npub = ?1", [npub]);
  }
  listAvailableForManagerNpub(npub) {
    return this.db.query(`SELECT DISTINCT
           b.backend_connection_id, b.managed_by_npub, b.backend_base_url, b.service_npub,
           b.setup_workspace_owner_npub, b.setup_source_app_npub, b.setup_source_app_schema_namespace,
           b.setup_connection_token_ref, b.setup_capability_defaults_json,
           b.relay_urls_json, b.openapi_url, b.docs_url, b.health_url, b.supported_version,
           b.share_policy, b.health_status, b.last_health_result_json, b.created_at, b.updated_at
         FROM backend_connections b
         LEFT JOIN backend_connection_grants g
           ON g.backend_connection_id = b.backend_connection_id
          AND g.grant_kind = 'manager_npub'
          AND g.grantee_npub = ?1
          AND b.share_policy = 'selected_users'
         WHERE b.managed_by_npub = ?1
            OR g.grantee_npub = ?1
            OR b.share_policy = 'shared_service'
         ORDER BY b.updated_at DESC`).all(npub).map((row) => this.mapRow(row));
  }
  getById(backendConnectionId) {
    return this.getWhere("backend_connection_id = ?1", [backendConnectionId]);
  }
  listAll() {
    return this.listWhere("1 = 1", []);
  }
  findReusable(input) {
    if (input.serviceNpub) {
      const match = this.getWhere("managed_by_npub = ?1 AND backend_base_url = ?2 AND service_npub = ?3", [input.managedByNpub, input.backendBaseUrl, input.serviceNpub]);
      if (match) {
        return match;
      }
    }
    return this.getWhere("managed_by_npub = ?1 AND backend_base_url = ?2 AND service_npub IS NULL", [input.managedByNpub, input.backendBaseUrl]);
  }
  findReusableForInstance(input) {
    if (input.serviceNpub) {
      const match = this.getWhere("backend_base_url = ?1 AND service_npub = ?2", [input.backendBaseUrl, input.serviceNpub]);
      if (match) {
        return match;
      }
    }
    return this.getWhere("backend_base_url = ?1 AND service_npub IS NULL", [input.backendBaseUrl]);
  }
  createDefault(input) {
    const now = new Date().toISOString();
    return {
      backendConnectionId: randomUUID3(),
      managedByNpub: input.managedByNpub,
      backendBaseUrl: input.backendBaseUrl,
      serviceNpub: input.serviceNpub ?? null,
      setupWorkspaceOwnerNpub: input.setupWorkspaceOwnerNpub ?? null,
      setupSourceAppNpub: input.setupSourceAppNpub ?? null,
      setupSourceAppSchemaNamespace: input.setupSourceAppSchemaNamespace ?? null,
      setupConnectionTokenRef: input.setupConnectionTokenRef ?? null,
      setupCapabilityDefaults: input.setupCapabilityDefaults ?? [],
      relayUrls: input.relayUrls ?? [],
      openapiUrl: input.openapiUrl ?? null,
      docsUrl: input.docsUrl ?? null,
      healthUrl: input.healthUrl ?? null,
      supportedVersion: input.supportedVersion ?? null,
      sharePolicy: "private",
      healthStatus: "degraded",
      lastHealthResult: null,
      createdAt: now,
      updatedAt: now
    };
  }
  save(record) {
    const transport = normalizeTowerTransport(record.transport, record.backendBaseUrl);
    this.db.transaction(() => {
      this.db.query(`INSERT INTO backend_connections (
         backend_connection_id, managed_by_npub, backend_base_url, service_npub,
         setup_workspace_owner_npub, setup_source_app_npub, setup_source_app_schema_namespace,
         setup_connection_token_ref, setup_capability_defaults_json,
         relay_urls_json, openapi_url, docs_url, health_url, supported_version,
         share_policy, health_status, last_health_result_json, created_at, updated_at
       ) VALUES (
         ?1, ?2, ?3, ?4,
         ?5, ?6, ?7, ?8, ?9,
         ?10, ?11, ?12, ?13, ?14,
         ?15, ?16, ?17, ?18, ?19
       )
       ON CONFLICT(backend_connection_id) DO UPDATE SET
         managed_by_npub = excluded.managed_by_npub,
         backend_base_url = excluded.backend_base_url,
         service_npub = excluded.service_npub,
         setup_workspace_owner_npub = excluded.setup_workspace_owner_npub,
         setup_source_app_npub = excluded.setup_source_app_npub,
         setup_source_app_schema_namespace = excluded.setup_source_app_schema_namespace,
         setup_connection_token_ref = excluded.setup_connection_token_ref,
         setup_capability_defaults_json = excluded.setup_capability_defaults_json,
         relay_urls_json = excluded.relay_urls_json,
         openapi_url = excluded.openapi_url,
         docs_url = excluded.docs_url,
         health_url = excluded.health_url,
         supported_version = excluded.supported_version,
         share_policy = excluded.share_policy,
         health_status = excluded.health_status,
         last_health_result_json = excluded.last_health_result_json,
         updated_at = excluded.updated_at`).run(record.backendConnectionId, record.managedByNpub, record.backendBaseUrl, record.serviceNpub, record.setupWorkspaceOwnerNpub, record.setupSourceAppNpub, record.setupSourceAppSchemaNamespace, record.setupConnectionTokenRef, serialiseJsonValue(record.setupCapabilityDefaults ?? []), serialiseJsonValue(record.relayUrls), record.openapiUrl, record.docsUrl, record.healthUrl, record.supportedVersion, record.sharePolicy, record.healthStatus, serialiseJsonValue(record.lastHealthResult), record.createdAt, record.updatedAt);
      this.db.query(`INSERT INTO backend_connection_transports (backend_connection_id, config_json)
        VALUES (?1, ?2) ON CONFLICT(backend_connection_id) DO UPDATE SET config_json = excluded.config_json`).run(record.backendConnectionId, JSON.stringify(transport));
    })();
    return this.getById(record.backendConnectionId) ?? record;
  }
  backfillFromLegacySubscription(subscription) {
    if (subscription.backendConnectionId || !subscription.managedByNpub || !subscription.backendBaseUrl) {
      return null;
    }
    const backendBaseUrl = normaliseBackendBaseUrl(subscription.backendBaseUrl);
    const existing = this.findReusable({
      managedByNpub: subscription.managedByNpub,
      backendBaseUrl,
      serviceNpub: null
    });
    const baseRecord = existing ?? this.createDefault({
      managedByNpub: subscription.managedByNpub,
      backendBaseUrl
    });
    return this.save({
      ...baseRecord,
      backendBaseUrl,
      setupWorkspaceOwnerNpub: baseRecord.setupWorkspaceOwnerNpub ?? subscription.workspaceOwnerNpub,
      setupSourceAppNpub: baseRecord.setupSourceAppNpub ?? subscription.sourceAppNpub,
      setupSourceAppSchemaNamespace: baseRecord.setupSourceAppSchemaNamespace ?? subscription.sourceAppSchemaNamespace ?? null,
      setupConnectionTokenRef: baseRecord.setupConnectionTokenRef ?? subscription.connectionTokenRef ?? null,
      setupCapabilityDefaults: baseRecord.setupCapabilityDefaults.length > 0 ? baseRecord.setupCapabilityDefaults : subscription.capabilityDefaults ?? [],
      healthStatus: subscription.healthStatus,
      lastHealthResult: baseRecord.lastHealthResult ?? subscription.lastAuthResult ?? subscription.lastRecordPullResult ?? null,
      updatedAt: new Date().toISOString()
    });
  }
  listGrants(backendConnectionId) {
    return this.db.query(`SELECT backend_connection_id, grant_kind, grantee_npub, created_at, updated_at
         FROM backend_connection_grants
         WHERE backend_connection_id = ?1
         ORDER BY grant_kind ASC, grantee_npub ASC`).all(backendConnectionId).map((row) => this.mapGrantRow(row));
  }
  grantToManager(backendConnectionId, granteeNpub) {
    return this.saveGrant({
      backendConnectionId,
      grantKind: "manager_npub",
      granteeNpub
    });
  }
  grantToSharedService(backendConnectionId) {
    return this.saveGrant({
      backendConnectionId,
      grantKind: "shared_service",
      granteeNpub: null
    });
  }
  replaceAvailabilityGrants(input) {
    const managerNpubs = Array.from(new Set((input.managerNpubs ?? []).map((npub) => npub.trim()).filter((npub) => npub.length > 0)));
    this.db.query("DELETE FROM backend_connection_grants WHERE backend_connection_id = ?1").run(input.backendConnectionId);
    for (const granteeNpub of managerNpubs) {
      this.grantToManager(input.backendConnectionId, granteeNpub);
    }
    if (input.sharedService) {
      this.grantToSharedService(input.backendConnectionId);
    }
    const record = this.getById(input.backendConnectionId);
    if (record) {
      this.save({
        ...record,
        sharePolicy: input.sharedService ? "shared_service" : managerNpubs.length > 0 ? "selected_users" : "private",
        updatedAt: new Date().toISOString()
      });
    }
    return this.listGrants(input.backendConnectionId);
  }
  hasManagerGrant(backendConnectionId, granteeNpub) {
    const row = this.db.query(`SELECT 1
         FROM backend_connection_grants
         WHERE backend_connection_id = ?1
           AND grant_kind = 'manager_npub'
           AND grantee_npub = ?2
         LIMIT 1`).get(backendConnectionId, granteeNpub);
    return Boolean(row);
  }
  hasSharedServiceGrant(backendConnectionId) {
    const row = this.db.query(`SELECT 1
         FROM backend_connection_grants
         WHERE backend_connection_id = ?1
           AND grant_kind = 'shared_service'
         LIMIT 1`).get(backendConnectionId);
    return Boolean(row);
  }
  saveGrant(input) {
    const now = new Date().toISOString();
    this.db.query(`INSERT INTO backend_connection_grants (
         backend_connection_id, grant_kind, grantee_npub, created_at, updated_at
       ) VALUES (
         ?1, ?2, ?3, ?4, ?5
       )
       ON CONFLICT(backend_connection_id, grant_kind, grantee_npub) DO UPDATE SET
         updated_at = excluded.updated_at`).run(input.backendConnectionId, input.grantKind, input.granteeNpub ?? "", now, now);
    return {
      backendConnectionId: input.backendConnectionId,
      grantKind: input.grantKind,
      granteeNpub: input.grantKind === "shared_service" ? null : input.granteeNpub,
      createdAt: now,
      updatedAt: now
    };
  }
  listWhere(whereClause, args) {
    return this.db.query(`SELECT
           backend_connection_id, managed_by_npub, backend_base_url, service_npub,
           setup_workspace_owner_npub, setup_source_app_npub, setup_source_app_schema_namespace,
           setup_connection_token_ref, setup_capability_defaults_json,
           relay_urls_json, openapi_url, docs_url, health_url, supported_version,
           share_policy, health_status, last_health_result_json, created_at, updated_at
         FROM backend_connections
         WHERE ${whereClause}
         ORDER BY updated_at DESC`).all(...args).map((row) => this.mapRow(row));
  }
  getWhere(whereClause, args) {
    const row = this.db.query(`SELECT
           backend_connection_id, managed_by_npub, backend_base_url, service_npub,
           setup_workspace_owner_npub, setup_source_app_npub, setup_source_app_schema_namespace,
           setup_connection_token_ref, setup_capability_defaults_json,
           relay_urls_json, openapi_url, docs_url, health_url, supported_version,
           share_policy, health_status, last_health_result_json, created_at, updated_at
         FROM backend_connections
         WHERE ${whereClause}
         LIMIT 1`).get(...args);
    return row ? this.mapRow(row) : null;
  }
  mapRow(row) {
    const transportRow = this.db.query("SELECT config_json FROM backend_connection_transports WHERE backend_connection_id = ?1").get(row.backend_connection_id);
    return {
      transport: normalizeTowerTransport(transportRow ? JSON.parse(transportRow.config_json) : null, row.backend_base_url),
      backendConnectionId: row.backend_connection_id,
      managedByNpub: row.managed_by_npub,
      backendBaseUrl: row.backend_base_url,
      serviceNpub: row.service_npub ?? null,
      setupWorkspaceOwnerNpub: row.setup_workspace_owner_npub ?? null,
      setupSourceAppNpub: row.setup_source_app_npub ?? null,
      setupSourceAppSchemaNamespace: row.setup_source_app_schema_namespace ?? null,
      setupConnectionTokenRef: row.setup_connection_token_ref ?? null,
      setupCapabilityDefaults: parseJsonArray(row.setup_capability_defaults_json ?? null),
      relayUrls: parseJsonArray(row.relay_urls_json ?? null),
      openapiUrl: row.openapi_url ?? null,
      docsUrl: row.docs_url ?? null,
      healthUrl: row.health_url ?? null,
      supportedVersion: row.supported_version ?? null,
      sharePolicy: row.share_policy,
      healthStatus: row.health_status,
      lastHealthResult: parseJsonValue(row.last_health_result_json ?? null),
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
  mapGrantRow(row) {
    const grantKind = row.grant_kind;
    return {
      backendConnectionId: row.backend_connection_id,
      grantKind,
      granteeNpub: grantKind === "shared_service" ? null : row.grantee_npub ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }
  initialise() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS backend_connection_transports (
        backend_connection_id TEXT PRIMARY KEY,
        config_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS backend_connections (
        backend_connection_id TEXT PRIMARY KEY,
        managed_by_npub TEXT NOT NULL,
        backend_base_url TEXT NOT NULL,
        service_npub TEXT,
        setup_workspace_owner_npub TEXT,
        setup_source_app_npub TEXT,
        setup_source_app_schema_namespace TEXT,
        setup_connection_token_ref TEXT,
        setup_capability_defaults_json TEXT,
        relay_urls_json TEXT,
        openapi_url TEXT,
        docs_url TEXT,
        health_url TEXT,
        supported_version TEXT,
        share_policy TEXT NOT NULL,
        health_status TEXT NOT NULL,
        last_health_result_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_backend_connections_manager
        ON backend_connections(managed_by_npub, updated_at DESC);

      CREATE UNIQUE INDEX IF NOT EXISTS idx_backend_connections_manager_service
        ON backend_connections(managed_by_npub, backend_base_url, service_npub);

      CREATE TABLE IF NOT EXISTS backend_connection_grants (
        backend_connection_id TEXT NOT NULL,
        grant_kind TEXT NOT NULL,
        grantee_npub TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (backend_connection_id, grant_kind, grantee_npub),
        FOREIGN KEY (backend_connection_id)
          REFERENCES backend_connections(backend_connection_id)
          ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_backend_connection_grants_grantee
        ON backend_connection_grants(grantee_npub, backend_connection_id);
    `);
    if (!hasColumn(this.db, "backend_connections", "setup_workspace_owner_npub")) {
      this.db.exec("ALTER TABLE backend_connections ADD COLUMN setup_workspace_owner_npub TEXT");
    }
    if (!hasColumn(this.db, "backend_connections", "setup_source_app_npub")) {
      this.db.exec("ALTER TABLE backend_connections ADD COLUMN setup_source_app_npub TEXT");
    }
    if (!hasColumn(this.db, "backend_connections", "setup_source_app_schema_namespace")) {
      this.db.exec("ALTER TABLE backend_connections ADD COLUMN setup_source_app_schema_namespace TEXT");
    }
    if (!hasColumn(this.db, "backend_connections", "setup_connection_token_ref")) {
      this.db.exec("ALTER TABLE backend_connections ADD COLUMN setup_connection_token_ref TEXT");
    }
    if (!hasColumn(this.db, "backend_connections", "setup_capability_defaults_json")) {
      this.db.exec("ALTER TABLE backend_connections ADD COLUMN setup_capability_defaults_json TEXT");
    }
  }
}
var DEFAULT_DB_PATH, backendConnectionStore;
var init_backend_connection_store = __esm(() => {
  init_message_store();
  init_tower_client();
  init_tower_transport_config();
  DEFAULT_DB_PATH = databaseFile;
  backendConnectionStore = new BackendConnectionStore;
});

// src/agent-chat/workspace-subscription-store.ts
var exports_workspace_subscription_store = {};
__export(exports_workspace_subscription_store, {
  workspaceSubscriptionStore: () => workspaceSubscriptionStore
});
import { randomUUID as randomUUID4 } from "crypto";
import { mkdirSync as mkdirSync3 } from "fs";
import { dirname as dirname3 } from "path";
import { Database as Database3 } from "bun:sqlite";
function parseJsonValue2(value) {
  if (!value) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
function serialiseJsonValue2(value) {
  return value == null ? null : JSON.stringify(value);
}
function parseJsonArray2(value) {
  const parsed = parseJsonValue2(value);
  return Array.isArray(parsed) ? parsed.filter((entry) => typeof entry === "string" && entry.length > 0) : [];
}
function hasColumn2(db, tableName, columnName) {
  const rows = db.query(`PRAGMA table_info(${tableName})`).all();
  return rows.some((row) => row.name === columnName);
}

class WorkspaceSubscriptionStore {
  db;
  constructor(filePath = DEFAULT_DB_PATH2) {
    mkdirSync3(dirname3(filePath), { recursive: true });
    this.db = new Database3(filePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.initialise();
  }
  listForManagerNpub(npub) {
    return this.listWhere("managed_by_npub = ?1", [npub]);
  }
  listLegacyDirectSubscriptions() {
    return this.listWhere("backend_connection_id IS NULL AND managed_by_npub IS NOT NULL", []);
  }
  listStartupCandidates() {
    return this.listWhere(`lifecycle_status = 'active'
        AND sse_status != 'disabled'`, []);
  }
  listAll() {
    return this.listWhere("1 = 1", []);
  }
  getBySubscriptionId(subscriptionId) {
    return this.getWhere("subscription_id = ?1", [subscriptionId]);
  }
  getByWorkspaceAndBot(workspaceOwnerNpub, botNpub) {
    return this.getWhere("workspace_owner_npub = ?1 AND bot_npub = ?2", [workspaceOwnerNpub, botNpub]);
  }
  getBySubscriptionScope(input) {
    return this.getWhere(`(backend_connection_id = ?1 OR (?1 IS NULL AND backend_connection_id IS NULL))
        AND managed_by_npub = ?2
        AND workspace_owner_npub = ?3
        AND source_app_npub = ?4
        AND bot_npub = ?5
        AND (source_app_schema_namespace IS NULL OR source_app_schema_namespace NOT LIKE 'ambulando:fresh_app:v1:%')
        AND (agent_profile_id = ?6 OR (?6 IS NULL AND agent_profile_id IS NULL))
        AND (?7 IS NULL OR tower_service_npub = ?7 OR tower_service_npub IS NULL)
        AND (?8 IS NULL OR workspace_id = ?8 OR workspace_id IS NULL)
        AND (?9 IS NULL OR workspace_service_npub = ?9 OR workspace_service_npub IS NULL)`, [
      input.backendConnectionId ?? null,
      input.managedByNpub,
      input.workspaceOwnerNpub,
      input.sourceAppNpub,
      input.botNpub,
      input.agentProfileId ?? null,
      input.towerServiceNpub ?? null,
      input.workspaceId ?? null,
      input.workspaceServiceNpub ?? null
    ]);
  }
  save(record) {
    const bindings = [
      record.subscriptionId,
      record.backendConnectionId ?? null,
      record.workspaceOwnerNpub,
      record.backendBaseUrl,
      record.towerServiceNpub ?? null,
      record.workspaceId ?? null,
      record.workspaceServiceNpub ?? null,
      record.botNpub,
      record.sourceAppNpub,
      record.onboardingSource ?? "manual",
      record.lifecycleStatus ?? "active",
      record.lifecycleChangedAt ?? record.updatedAt,
      record.discoveryEventId ?? null,
      record.discoveryEventCreatedAt ?? null,
      record.discoveryDedupeKey ?? null,
      record.connectionTokenRef ?? null,
      record.agentProfileId ?? null,
      record.sourceAppSchemaNamespace ?? null,
      serialiseJsonValue2(record.capabilityDefaults ?? []),
      serialiseJsonValue2(record.dispatchRouteIds ?? []),
      record.lastSyncCursor ?? null,
      record.lastEventPollOkAt ?? null,
      record.lastEventPollErrorAt ?? null,
      record.lastEventPollErrorCode ?? null,
      record.lastEventPollEventCount ?? null,
      record.lastEventPollLagMs ?? null,
      record.lastPipelineRunId ?? null,
      record.wsKeyNpub,
      record.wsKeyStatus,
      record.groupKeyStatus,
      record.sseStatus,
      record.healthStatus,
      record.triggerConfigRecordId,
      record.lastSseEventId,
      record.lastAuthOkAt,
      record.lastGroupRefreshAt,
      record.lastErrorCode,
      record.lastErrorAt,
      record.createdAt,
      record.updatedAt,
      record.managedByNpub ?? null,
      record.wsKeyBlobJson,
      record.wrappedGroupKeysJson,
      serialiseJsonValue2(record.lastAuthResult),
      serialiseJsonValue2(record.lastGroupRefreshResult),
      serialiseJsonValue2(record.lastRecordPullResult),
      serialiseJsonValue2(record.lastDecryptResult),
      serialiseJsonValue2(record.lastRoutingResult),
      serialiseJsonValue2(record.lastSseEvent),
      serialiseJsonValue2(record.recentSseEvents ?? []),
      serialiseJsonValue2(record.recentDispatches ?? []),
      record.lastSuccessfulStartupReloadAt
    ];
    this.db.query(`INSERT INTO workspace_subscriptions (
         subscription_id, backend_connection_id, workspace_owner_npub, backend_base_url,
         tower_service_npub, workspace_id, workspace_service_npub, bot_npub, source_app_npub,
         onboarding_source, lifecycle_status, lifecycle_changed_at,
         discovery_event_id, discovery_event_created_at, discovery_dedupe_key,
         connection_token_ref, agent_profile_id, source_app_schema_namespace, capability_defaults_json,
         dispatch_route_ids_json, last_sync_cursor, last_event_poll_ok_at, last_event_poll_error_at,
         last_event_poll_error_code, last_event_poll_event_count, last_event_poll_lag_ms, last_pipeline_run_id,
         ws_key_npub, ws_key_status, group_key_status, sse_status, health_status,
         trigger_config_record_id, last_sse_event_id, last_auth_ok_at, last_group_refresh_at,
         last_error_code, last_error_at, created_at, updated_at, managed_by_npub,
         ws_key_blob_json, wrapped_group_keys_json, last_auth_result_json,
         last_group_refresh_result_json, last_record_pull_result_json, last_decrypt_result_json, last_routing_result_json,
         last_sse_event_json, recent_sse_events_json, recent_dispatches_json, last_successful_startup_reload_at
       ) VALUES (
         ?1, ?2, ?3, ?4, ?5, ?6,
         ?7, ?8, ?9,
         ?10, ?11, ?12, ?13, ?14, ?15,
         ?16, ?17, ?18, ?19,
         ?20, ?21, ?22, ?23,
         ?24, ?25, ?26, ?27,
         ?28, ?29, ?30, ?31, ?32,
         ?33, ?34, ?35, ?36,
         ?37, ?38, ?39, ?40, ?41,
         ?42, ?43, ?44,
         ?45, ?46, ?47, ?48,
         ?49, ?50, ?51, ?52
       )
       ON CONFLICT(subscription_id) DO UPDATE SET
         backend_connection_id = excluded.backend_connection_id,
         workspace_owner_npub = excluded.workspace_owner_npub,
         backend_base_url = excluded.backend_base_url,
         tower_service_npub = excluded.tower_service_npub,
         workspace_id = excluded.workspace_id,
         workspace_service_npub = excluded.workspace_service_npub,
         bot_npub = excluded.bot_npub,
         source_app_npub = excluded.source_app_npub,
         onboarding_source = excluded.onboarding_source,
         lifecycle_status = excluded.lifecycle_status,
         lifecycle_changed_at = excluded.lifecycle_changed_at,
         discovery_event_id = excluded.discovery_event_id,
         discovery_event_created_at = excluded.discovery_event_created_at,
         discovery_dedupe_key = excluded.discovery_dedupe_key,
         connection_token_ref = excluded.connection_token_ref,
         agent_profile_id = excluded.agent_profile_id,
         source_app_schema_namespace = excluded.source_app_schema_namespace,
         capability_defaults_json = excluded.capability_defaults_json,
         dispatch_route_ids_json = excluded.dispatch_route_ids_json,
         last_sync_cursor = excluded.last_sync_cursor,
         last_event_poll_ok_at = excluded.last_event_poll_ok_at,
         last_event_poll_error_at = excluded.last_event_poll_error_at,
         last_event_poll_error_code = excluded.last_event_poll_error_code,
         last_event_poll_event_count = excluded.last_event_poll_event_count,
         last_event_poll_lag_ms = excluded.last_event_poll_lag_ms,
         last_pipeline_run_id = excluded.last_pipeline_run_id,
         ws_key_npub = excluded.ws_key_npub,
         ws_key_status = excluded.ws_key_status,
         group_key_status = excluded.group_key_status,
         sse_status = excluded.sse_status,
         health_status = excluded.health_status,
         trigger_config_record_id = excluded.trigger_config_record_id,
         last_sse_event_id = excluded.last_sse_event_id,
         last_auth_ok_at = excluded.last_auth_ok_at,
         last_group_refresh_at = excluded.last_group_refresh_at,
         last_error_code = excluded.last_error_code,
         last_error_at = excluded.last_error_at,
         updated_at = excluded.updated_at,
         managed_by_npub = excluded.managed_by_npub,
         ws_key_blob_json = excluded.ws_key_blob_json,
         wrapped_group_keys_json = excluded.wrapped_group_keys_json,
         last_auth_result_json = excluded.last_auth_result_json,
         last_group_refresh_result_json = excluded.last_group_refresh_result_json,
         last_record_pull_result_json = excluded.last_record_pull_result_json,
         last_decrypt_result_json = excluded.last_decrypt_result_json,
         last_routing_result_json = excluded.last_routing_result_json,
         last_sse_event_json = excluded.last_sse_event_json,
         recent_sse_events_json = excluded.recent_sse_events_json,
         recent_dispatches_json = excluded.recent_dispatches_json,
         last_successful_startup_reload_at = excluded.last_successful_startup_reload_at`).run(...bindings);
    return this.getBySubscriptionId(record.subscriptionId) ?? record;
  }
  createDefault(input) {
    const now = new Date().toISOString();
    return {
      subscriptionId: randomUUID4(),
      backendConnectionId: input.backendConnectionId ?? null,
      workspaceOwnerNpub: input.workspaceOwnerNpub,
      backendBaseUrl: input.backendBaseUrl,
      towerServiceNpub: input.towerServiceNpub ?? null,
      workspaceId: input.workspaceId ?? null,
      workspaceServiceNpub: input.workspaceServiceNpub ?? null,
      botNpub: input.botNpub,
      sourceAppNpub: input.sourceAppNpub,
      onboardingSource: input.onboardingSource ?? "manual",
      lifecycleStatus: "active",
      lifecycleChangedAt: now,
      discoveryEventId: null,
      discoveryEventCreatedAt: null,
      discoveryDedupeKey: null,
      connectionTokenRef: input.connectionTokenRef ?? null,
      agentProfileId: input.agentProfileId ?? null,
      sourceAppSchemaNamespace: input.sourceAppSchemaNamespace ?? null,
      capabilityDefaults: input.capabilityDefaults ?? [],
      dispatchRouteIds: input.dispatchRouteIds ?? [],
      lastSyncCursor: null,
      lastEventPollOkAt: null,
      lastEventPollErrorAt: null,
      lastEventPollErrorCode: null,
      lastEventPollEventCount: null,
      lastEventPollLagMs: null,
      lastPipelineRunId: null,
      wsKeyNpub: null,
      wsKeyStatus: "pending",
      groupKeyStatus: "pending",
      sseStatus: "disconnected",
      healthStatus: "degraded",
      triggerConfigRecordId: input.triggerConfigRecordId ?? null,
      lastSseEventId: null,
      lastAuthOkAt: null,
      lastGroupRefreshAt: null,
      lastErrorCode: null,
      lastErrorAt: null,
      createdAt: now,
      updatedAt: now,
      managedByNpub: input.managedByNpub,
      wsKeyBlobJson: null,
      wrappedGroupKeysJson: null,
      lastAuthResult: null,
      lastGroupRefreshResult: null,
      lastRecordPullResult: null,
      lastDecryptResult: null,
      lastRoutingResult: null,
      lastSseEvent: null,
      recentSseEvents: [],
      recentDispatches: [],
      lastSuccessfulStartupReloadAt: null
    };
  }
  delete(subscriptionId) {
    const result = this.db.query("DELETE FROM workspace_subscriptions WHERE subscription_id = ?1").run(subscriptionId);
    return result.changes > 0;
  }
  listWhere(whereClause, args) {
    return this.db.query(`SELECT
           subscription_id,
           backend_connection_id,
           workspace_owner_npub,
           backend_base_url,
           tower_service_npub,
           workspace_id,
           workspace_service_npub,
           bot_npub,
           source_app_npub,
           onboarding_source,
           lifecycle_status,
           lifecycle_changed_at,
           discovery_event_id,
           discovery_event_created_at,
           discovery_dedupe_key,
           connection_token_ref,
           agent_profile_id,
           source_app_schema_namespace,
           capability_defaults_json,
           dispatch_route_ids_json,
           last_sync_cursor,
           last_event_poll_ok_at,
           last_event_poll_error_at,
           last_event_poll_error_code,
           last_event_poll_event_count,
           last_event_poll_lag_ms,
           last_pipeline_run_id,
           ws_key_npub,
           ws_key_status,
           group_key_status,
           sse_status,
           health_status,
           trigger_config_record_id,
           last_sse_event_id,
           last_auth_ok_at,
           last_group_refresh_at,
           last_error_code,
           last_error_at,
           created_at,
           updated_at,
           managed_by_npub,
           ws_key_blob_json,
           wrapped_group_keys_json,
           last_auth_result_json,
           last_group_refresh_result_json,
           last_record_pull_result_json,
           last_decrypt_result_json,
           last_routing_result_json,
           last_sse_event_json,
           recent_sse_events_json,
           recent_dispatches_json,
           last_successful_startup_reload_at
         FROM workspace_subscriptions
         WHERE ${whereClause}
         ORDER BY updated_at DESC`).all(...args).map((row) => this.mapRow(row));
  }
  getWhere(whereClause, args) {
    const row = this.db.query(`SELECT
           subscription_id,
           backend_connection_id,
           workspace_owner_npub,
           backend_base_url,
           tower_service_npub,
           workspace_id,
           workspace_service_npub,
           bot_npub,
           source_app_npub,
           onboarding_source,
           lifecycle_status,
           lifecycle_changed_at,
           discovery_event_id,
           discovery_event_created_at,
           discovery_dedupe_key,
           connection_token_ref,
           agent_profile_id,
           source_app_schema_namespace,
           capability_defaults_json,
           dispatch_route_ids_json,
           last_sync_cursor,
           last_event_poll_ok_at,
           last_event_poll_error_at,
           last_event_poll_error_code,
           last_event_poll_event_count,
           last_event_poll_lag_ms,
           last_pipeline_run_id,
           ws_key_npub,
           ws_key_status,
           group_key_status,
           sse_status,
           health_status,
           trigger_config_record_id,
           last_sse_event_id,
           last_auth_ok_at,
           last_group_refresh_at,
           last_error_code,
           last_error_at,
           created_at,
           updated_at,
           managed_by_npub,
           ws_key_blob_json,
           wrapped_group_keys_json,
           last_auth_result_json,
           last_group_refresh_result_json,
           last_record_pull_result_json,
           last_decrypt_result_json,
           last_routing_result_json,
           last_sse_event_json,
           recent_sse_events_json,
           recent_dispatches_json,
           last_successful_startup_reload_at
         FROM workspace_subscriptions
         WHERE ${whereClause}
         LIMIT 1`).get(...args);
    return row ? this.mapRow(row) : null;
  }
  mapRow(row) {
    return {
      subscriptionId: row.subscription_id,
      backendConnectionId: row.backend_connection_id ?? null,
      workspaceOwnerNpub: row.workspace_owner_npub,
      backendBaseUrl: row.backend_base_url,
      towerServiceNpub: row.tower_service_npub ?? null,
      workspaceId: row.workspace_id ?? null,
      workspaceServiceNpub: row.workspace_service_npub ?? null,
      botNpub: row.bot_npub,
      sourceAppNpub: row.source_app_npub,
      onboardingSource: row.onboarding_source || "manual",
      lifecycleStatus: row.lifecycle_status || "active",
      lifecycleChangedAt: row.lifecycle_changed_at || row.updated_at,
      discoveryEventId: row.discovery_event_id ?? null,
      discoveryEventCreatedAt: row.discovery_event_created_at == null ? null : Number(row.discovery_event_created_at),
      discoveryDedupeKey: row.discovery_dedupe_key ?? null,
      connectionTokenRef: row.connection_token_ref ?? null,
      agentProfileId: row.agent_profile_id ?? null,
      sourceAppSchemaNamespace: row.source_app_schema_namespace ?? null,
      capabilityDefaults: parseJsonArray2(row.capability_defaults_json ?? null),
      dispatchRouteIds: parseJsonArray2(row.dispatch_route_ids_json ?? null),
      lastSyncCursor: row.last_sync_cursor ?? null,
      lastEventPollOkAt: row.last_event_poll_ok_at ?? null,
      lastEventPollErrorAt: row.last_event_poll_error_at ?? null,
      lastEventPollErrorCode: row.last_event_poll_error_code ?? null,
      lastEventPollEventCount: row.last_event_poll_event_count == null ? null : Number(row.last_event_poll_event_count),
      lastEventPollLagMs: row.last_event_poll_lag_ms == null ? null : Number(row.last_event_poll_lag_ms),
      lastPipelineRunId: row.last_pipeline_run_id ?? null,
      wsKeyNpub: row.ws_key_npub ?? null,
      wsKeyStatus: row.ws_key_status,
      groupKeyStatus: row.group_key_status,
      sseStatus: row.sse_status,
      healthStatus: row.health_status,
      triggerConfigRecordId: row.trigger_config_record_id ?? null,
      lastSseEventId: row.last_sse_event_id ?? null,
      lastAuthOkAt: row.last_auth_ok_at ?? null,
      lastGroupRefreshAt: row.last_group_refresh_at ?? null,
      lastErrorCode: row.last_error_code ?? null,
      lastErrorAt: row.last_error_at ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      managedByNpub: row.managed_by_npub ?? null,
      wsKeyBlobJson: row.ws_key_blob_json ?? null,
      wrappedGroupKeysJson: row.wrapped_group_keys_json ?? null,
      lastAuthResult: parseJsonValue2(row.last_auth_result_json ?? null),
      lastGroupRefreshResult: parseJsonValue2(row.last_group_refresh_result_json ?? null),
      lastRecordPullResult: parseJsonValue2(row.last_record_pull_result_json ?? null),
      lastDecryptResult: parseJsonValue2(row.last_decrypt_result_json ?? null),
      lastRoutingResult: parseJsonValue2(row.last_routing_result_json ?? null),
      lastSseEvent: parseJsonValue2(row.last_sse_event_json ?? null),
      recentSseEvents: parseJsonValue2(row.recent_sse_events_json ?? null) ?? [],
      recentDispatches: parseJsonValue2(row.recent_dispatches_json ?? null) ?? [],
      lastSuccessfulStartupReloadAt: row.last_successful_startup_reload_at ?? null
    };
  }
  initialise() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workspace_subscriptions (
        subscription_id TEXT PRIMARY KEY,
        backend_connection_id TEXT,
        workspace_owner_npub TEXT NOT NULL,
        backend_base_url TEXT NOT NULL,
        tower_service_npub TEXT,
        workspace_id TEXT,
        workspace_service_npub TEXT,
        bot_npub TEXT NOT NULL,
        source_app_npub TEXT NOT NULL,
        onboarding_source TEXT NOT NULL DEFAULT 'manual',
        lifecycle_status TEXT NOT NULL DEFAULT 'active',
        lifecycle_changed_at TEXT NOT NULL DEFAULT '',
        discovery_event_id TEXT,
        discovery_event_created_at INTEGER,
        discovery_dedupe_key TEXT,
        connection_token_ref TEXT,
        agent_profile_id TEXT,
        source_app_schema_namespace TEXT,
        capability_defaults_json TEXT,
        dispatch_route_ids_json TEXT,
        last_sync_cursor TEXT,
        last_event_poll_ok_at TEXT,
        last_event_poll_error_at TEXT,
        last_event_poll_error_code TEXT,
        last_event_poll_event_count INTEGER,
        last_event_poll_lag_ms INTEGER,
        last_pipeline_run_id TEXT,
        ws_key_npub TEXT,
        ws_key_status TEXT NOT NULL,
        group_key_status TEXT NOT NULL,
        sse_status TEXT NOT NULL,
        health_status TEXT NOT NULL,
        trigger_config_record_id TEXT,
        last_sse_event_id TEXT,
        last_auth_ok_at TEXT,
        last_group_refresh_at TEXT,
        last_error_code TEXT,
        last_error_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        managed_by_npub TEXT,
        ws_key_blob_json TEXT,
        wrapped_group_keys_json TEXT,
        last_auth_result_json TEXT,
        last_group_refresh_result_json TEXT,
        last_record_pull_result_json TEXT,
        last_decrypt_result_json TEXT,
        last_routing_result_json TEXT,
        last_sse_event_json TEXT,
        recent_sse_events_json TEXT,
        recent_dispatches_json TEXT,
        last_successful_startup_reload_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_managed_by
        ON workspace_subscriptions(managed_by_npub);

      CREATE INDEX IF NOT EXISTS idx_workspace_subscriptions_health
        ON workspace_subscriptions(health_status, sse_status);
    `);
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_record_pull_result_json")) {
      this.db.exec(`
        ALTER TABLE workspace_subscriptions
          ADD COLUMN last_record_pull_result_json TEXT
      `);
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_routing_result_json")) {
      this.db.exec(`
        ALTER TABLE workspace_subscriptions
          ADD COLUMN last_routing_result_json TEXT
      `);
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "recent_sse_events_json")) {
      this.db.exec(`
        ALTER TABLE workspace_subscriptions
          ADD COLUMN recent_sse_events_json TEXT
      `);
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "recent_dispatches_json")) {
      this.db.exec(`
        ALTER TABLE workspace_subscriptions
          ADD COLUMN recent_dispatches_json TEXT
      `);
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "backend_connection_id")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN backend_connection_id TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "connection_token_ref")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN connection_token_ref TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "onboarding_source")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN onboarding_source TEXT NOT NULL DEFAULT 'manual'");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "lifecycle_status")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN lifecycle_status TEXT NOT NULL DEFAULT 'active'");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "lifecycle_changed_at")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN lifecycle_changed_at TEXT NOT NULL DEFAULT ''");
      this.db.exec("UPDATE workspace_subscriptions SET lifecycle_changed_at = updated_at WHERE lifecycle_changed_at = ''");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "discovery_event_id")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN discovery_event_id TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "discovery_event_created_at")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN discovery_event_created_at INTEGER");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "discovery_dedupe_key")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN discovery_dedupe_key TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "agent_profile_id")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN agent_profile_id TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "source_app_schema_namespace")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN source_app_schema_namespace TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "capability_defaults_json")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN capability_defaults_json TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "dispatch_route_ids_json")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN dispatch_route_ids_json TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_sync_cursor")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_sync_cursor TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_event_poll_ok_at")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_event_poll_ok_at TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_event_poll_error_at")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_event_poll_error_at TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_event_poll_error_code")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_event_poll_error_code TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_event_poll_event_count")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_event_poll_event_count INTEGER");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_event_poll_lag_ms")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_event_poll_lag_ms INTEGER");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "last_pipeline_run_id")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN last_pipeline_run_id TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "tower_service_npub")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN tower_service_npub TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "workspace_id")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN workspace_id TEXT");
    }
    if (!hasColumn2(this.db, "workspace_subscriptions", "workspace_service_npub")) {
      this.db.exec("ALTER TABLE workspace_subscriptions ADD COLUMN workspace_service_npub TEXT");
    }
    this.db.exec(`
      DROP INDEX IF EXISTS idx_workspace_subscriptions_workspace_bot;
      DROP INDEX IF EXISTS idx_workspace_subscriptions_scope;

      CREATE UNIQUE INDEX IF NOT EXISTS idx_workspace_subscriptions_scope
        ON workspace_subscriptions(
          backend_connection_id,
          managed_by_npub,
          agent_profile_id,
          workspace_owner_npub,
          tower_service_npub,
          workspace_id,
          workspace_service_npub,
          source_app_npub,
          bot_npub,
          CASE WHEN source_app_schema_namespace LIKE 'ambulando:fresh_app:v1:%' THEN source_app_schema_namespace ELSE '' END
        );
    `);
  }
}
var DEFAULT_DB_PATH2, workspaceSubscriptionStore;
var init_workspace_subscription_store = __esm(() => {
  init_message_store();
  DEFAULT_DB_PATH2 = databaseFile;
  workspaceSubscriptionStore = new WorkspaceSubscriptionStore;
});

// src/agent-chat/tower-transport-runtime.ts
function transportForConnection(record) {
  const config = normalizeTowerTransport(record.transport, record.backendBaseUrl);
  const fingerprint = JSON.stringify([record.backendBaseUrl, config]);
  const previous = transports.get(record.backendConnectionId);
  if (previous?.fingerprint === fingerprint)
    return previous.transport;
  previous?.transport.close();
  const transport = new TowerTransport(record.backendBaseUrl, config, runtimeOverrides?.transportDeps);
  transports.set(record.backendConnectionId, { fingerprint, transport });
  return transport;
}
async function lookup(input, context, requireApproved = false) {
  const url = new URL(input);
  if (!context.backendConnectionId && !context.subscriptionId) {
    if (requireApproved)
      throw new Error("Approved Tower connection is required");
    if (url.hostname.endsWith(".fips"))
      throw new Error("FIPS destination has no approved Tower connection");
    return null;
  }
  const stores = runtimeOverrides?.connection && runtimeOverrides?.subscription ? { connection: runtimeOverrides.connection, subscription: runtimeOverrides.subscription } : await Promise.all([
    Promise.resolve().then(() => (init_backend_connection_store(), exports_backend_connection_store)),
    Promise.resolve().then(() => (init_workspace_subscription_store(), exports_workspace_subscription_store))
  ]).then(([{ backendConnectionStore }, { workspaceSubscriptionStore }]) => ({
    connection: (id) => backendConnectionStore.getById(id),
    subscription: (id) => workspaceSubscriptionStore.getBySubscriptionId(id)
  }));
  const record = resolveTowerRequestConnection(context, stores);
  if (!record) {
    if (requireApproved)
      throw new Error("Approved Tower connection is required");
    if (url.hostname.endsWith(".fips"))
      throw new Error("FIPS destination has no approved Tower connection");
    return null;
  }
  const transport = transportForConnection(record);
  transport.target(url);
  return transport;
}
function verifyTransportNip98Target(transport, input, init) {
  const actual = transport.target(input).toString();
  const auth = new Headers(init.headers).get("authorization");
  if (!auth)
    return;
  let target;
  try {
    const event = JSON.parse(Buffer.from(auth.replace(/^Nostr\s+/i, ""), "base64").toString());
    target = event.tags.find((tag) => tag[0] === "u")?.[1];
  } catch {
    throw new Error("Invalid NIP-98 authorization for Tower FIPS request");
  }
  if (target !== actual)
    throw new Error("Tower transport changed or NIP-98 target differs from approved request");
}
async function prepareTowerRequestUrl(input, context = {}, signal) {
  const transport = await lookup(input, context);
  return transport ? (await transport.prepare(input, signal)).toString() : input.toString();
}
async function fetchTowerRequest(input, init = {}, context = {}) {
  const transport = await lookup(input, context);
  if (!transport)
    return fetch(input, init);
  verifyTransportNip98Target(transport, input, init);
  return transport.fetch(input, init);
}
var transports, runtimeOverrides = null;
var init_tower_transport_runtime = __esm(() => {
  init_tower_transport();
  init_tower_transport_config();
  transports = new Map;
});

// src/agent-chat/yoke-bot-helpers.ts
import { pathToFileURL } from "url";
function resolveYokeBotHelpersUrl() {
  const override = Bun.env.AGENT_CHAT_YOKE_HELPERS_PATH?.trim();
  if (override) {
    return pathToFileURL(override).href;
  }
  return import.meta.resolve("@runwingman/flightdeck-cli/src/bot-helpers.js");
}
async function loadYokeBotHelpers() {
  if (!cachedModule) {
    const pendingModule = import(resolveYokeBotHelpersUrl()).then((module) => {
      const required = [
        "createBotWorkspaceKey",
        "loadBotWorkspaceKey",
        "signBotRequest",
        "signWorkspaceRequest",
        "fetchBotGroupKeys",
        "loadBotGroupKeys",
        "decryptChatRecord",
        "normalizeThreadId",
        "normalizeChannelParticipants",
        "normalizeChatRoutingContext"
      ];
      for (const key of required) {
        if (typeof module[key] !== "function") {
          throw new Error(`Yoke bot helper export missing: ${key}`);
        }
      }
      return module;
    });
    cachedModule = pendingModule;
    pendingModule.catch(() => {
      if (cachedModule === pendingModule)
        cachedModule = null;
    });
  }
  return cachedModule;
}
var cachedModule = null;
var init_yoke_bot_helpers = () => {};

// src/agent-chat/tower-client.ts
import { createHash as createHash2 } from "crypto";
function buildFlightDeckPgDocumentFileName(title, fallback) {
  const safeTitle = String(title || fallback || "document").trim().replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "document";
  const safeFallback = String(fallback || "record").trim().slice(0, 36) || "record";
  return `${safeTitle}-${safeFallback}.document.json`;
}
function buildFlightDeckPgDocumentContentBytes(body) {
  return new TextEncoder().encode(JSON.stringify({
    format: FLIGHT_DECK_DOCUMENT_CONTENT_FORMAT,
    content_model: {
      content: body,
      content_format: null,
      content_blocks: []
    }
  }));
}
function decodeFlightDeckPgDocumentContent(raw) {
  try {
    const parsed = JSON.parse(raw);
    const model = parsed && typeof parsed.content_model === "object" && parsed.content_model ? parsed.content_model : parsed;
    if (typeof model?.content === "string")
      return model.content;
  } catch {}
  return raw;
}
function normaliseBackendBaseUrl(baseUrl) {
  const trimmed = baseUrl.trim();
  const parsed = URL.parse(trimmed);
  if (!parsed || parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("backend_base_url must be an http or https URL");
  }
  return trimmed.replace(/\/+$/, "");
}
function encodeFlightDeckPgEventCursor(rowVersion) {
  return Buffer.from(JSON.stringify({ version: 1, rowVersion }), "utf8").toString("base64url");
}
function buildFlightDeckPgUrl(backendBaseUrl, path, params = {}) {
  const url = new URL(path, backendBaseUrl);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && String(value).trim().length > 0) {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}
async function signFlightDeckPgBotRequest(params) {
  const prepareHeaders = params.workspaceId ? { "x-flightdeck-pg-workspace-id": params.workspaceId } : undefined;
  const actualUrl = "towerTransport" in params.botIdentity && params.botIdentity.towerTransport ? await params.botIdentity.towerTransport.prepare(params.url, params.method, prepareHeaders) : await prepareTowerRequestUrl(params.url, params);
  if ("signNip98" in params.botIdentity) {
    return await params.botIdentity.signNip98({
      url: actualUrl,
      method: params.method,
      body: params.body ?? (new URL(actualUrl).hostname.endsWith(".fips") ? "" : params.body)
    });
  }
  const helpers = await loadYokeBotHelpers();
  return helpers.signBotRequest({
    botSecret: params.botIdentity.botSecret,
    botNpub: params.botIdentity.botNpub,
    url: actualUrl,
    method: params.method,
    body: params.body ?? null
  });
}
function sha256Hex(value) {
  return createHash2("sha256").update(value, "utf8").digest("hex");
}
function buildFlightDeckPgMessageInstructionSignature(params) {
  const bodySha256 = sha256Hex(params.body);
  const tags = [
    ["protocol", AGENT_INSTRUCTION_SIGNATURE_PROTOCOL],
    ["body_sha256", bodySha256],
    ["workspace_id", params.workspaceId],
    ["channel_id", params.channelId]
  ];
  if (params.threadId) {
    tags.push(["thread_id", params.threadId]);
  }
  if (params.mentionsSha256)
    tags.push(["mentions_sha256", params.mentionsSha256]);
  const event = finalizeEvent({
    kind: AGENT_INSTRUCTION_SIGNATURE_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: params.body
  }, params.botIdentity.botSecret);
  return {
    version: 1,
    protocol: AGENT_INSTRUCTION_SIGNATURE_PROTOCOL,
    kind: AGENT_INSTRUCTION_SIGNATURE_KIND,
    signer_npub: nip19_exports.npubEncode(event.pubkey),
    body_sha256: bodySha256,
    nostr_event: event
  };
}
async function buildFlightDeckPgMessageInstructionSignatureForIdentity(params) {
  if (!("signNostrEvent" in params.botIdentity)) {
    return buildFlightDeckPgMessageInstructionSignature({
      ...params,
      botIdentity: params.botIdentity
    });
  }
  const bodySha256 = sha256Hex(params.body);
  const tags = [
    ["protocol", AGENT_INSTRUCTION_SIGNATURE_PROTOCOL],
    ["body_sha256", bodySha256],
    ["workspace_id", params.workspaceId],
    ["channel_id", params.channelId]
  ];
  if (params.threadId)
    tags.push(["thread_id", params.threadId]);
  if (params.mentionsSha256)
    tags.push(["mentions_sha256", params.mentionsSha256]);
  const event = await params.botIdentity.signNostrEvent({
    kind: AGENT_INSTRUCTION_SIGNATURE_KIND,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: params.body
  });
  return {
    version: 1,
    protocol: AGENT_INSTRUCTION_SIGNATURE_PROTOCOL,
    kind: AGENT_INSTRUCTION_SIGNATURE_KIND,
    signer_npub: params.botIdentity.botNpub,
    body_sha256: bodySha256,
    nostr_event: event
  };
}
async function parseTowerError(response, stage) {
  const bodyText = await response.text().catch(() => "");
  let message = bodyText || response.statusText || stage;
  let details;
  try {
    const parsed = JSON.parse(bodyText);
    if (typeof parsed?.error === "string" && parsed.error.trim().length > 0) {
      message = parsed.error.trim();
    }
    details = parsed?.details;
    if (typeof parsed?.code === "string" && parsed.code.trim()) {
      return {
        status: response.status,
        message,
        detailCode: parsed.code.trim(),
        ...details !== undefined ? { details } : {}
      };
    }
  } catch {}
  return {
    status: response.status,
    message,
    detailCode: inferDetailCode(stage, response.status, message),
    ...details !== undefined ? { details } : {}
  };
}
async function fetchFlightDeckPgWorkspaceMe(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/me`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_workspace_me");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function fetchFlightDeckPgScopeChannels(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/scopes/${encodeURIComponent(params.scopeId)}/channels`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path, {
    limit: params.limit ?? 200
  });
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_scope_channels");
    throw Object.assign(new Error(error.message), error);
  }
  const payload = await response.json();
  return {
    ...payload,
    channels: Array.isArray(payload.channels) ? payload.channels : [],
    next_cursor: typeof payload.next_cursor === "string" ? payload.next_cursor : null
  };
}
async function fetchFlightDeckPgEvents(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/events`;
  const url = new URL(buildFlightDeckPgUrl(params.backendBaseUrl, path, {
    cursor: params.cursor ?? encodeFlightDeckPgEventCursor(0),
    limit: params.limit ?? 100
  }));
  for (const npub of [...new Set(params.audienceNpubs ?? [])].sort()) {
    url.searchParams.append("audience_npub", npub);
  }
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url: url.toString(),
    method: "GET"
  });
  const response = await fetchPgRequest(params, url.toString(), {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_events");
    throw Object.assign(new Error(error.message), error);
  }
  const payload = await response.json();
  return {
    ...payload,
    events: Array.isArray(payload.events) ? payload.events : [],
    next_cursor: typeof payload.next_cursor === "string" ? payload.next_cursor : null
  };
}
async function fetchFlightDeckPgChannelMessages(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/channels/${encodeURIComponent(params.channelId)}/messages`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path, {
    thread_id: params.threadId ?? null,
    effective_transcript: params.effectiveTranscript ? "true" : null,
    cursor: params.cursor ?? null,
    limit: params.limit ?? 200
  });
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_channel_messages");
    throw Object.assign(new Error(error.message), error);
  }
  const payload = await response.json();
  if (params.strictPagination && (!payload || !Array.isArray(payload.messages) || !(payload.next_cursor === null || typeof payload.next_cursor === "string" && payload.next_cursor.trim().length > 0))) {
    throw new Error("Invalid Flight Deck history page: messages and an explicit next_cursor are required");
  }
  return {
    ...payload,
    messages: Array.isArray(payload.messages) ? payload.messages : [],
    next_cursor: typeof payload.next_cursor === "string" ? payload.next_cursor : null
  };
}
async function createFlightDeckPgChannelMessage(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/channels/${encodeURIComponent(params.channelId)}/messages`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const createThread = params.threadId ? params.createThread : true;
  const body = {
    body: params.body,
    ...params.mentions?.length ? { mentions: params.mentions } : {},
    message_signature: await buildFlightDeckPgMessageInstructionSignatureForIdentity({
      botIdentity: params.botIdentity,
      body: params.body,
      workspaceId: params.workspaceId,
      channelId: params.channelId,
      threadId: params.threadId,
      mentionsSha256: mentionsAddressSelf(params.mentions ?? params.metadata?.mentions, params.botIdentity.botNpub) ? canonicalMentionsSha256(params.mentions ?? params.metadata?.mentions) : null
    }),
    ...params.selfAddress ? { origin_notification_id: params.selfAddress.originNotificationId } : {},
    ...params.threadId ? { thread_id: params.threadId } : {},
    ...createThread !== undefined ? { create_thread: createThread } : {},
    ...params.metadata ? { metadata: params.metadata } : {},
    ...params.clientRequestId ? { client_request_id: params.clientRequestId } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_channel_message_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function uploadFlightDeckPgStorageObject(params) {
  const preparePath = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/storage/prepare`;
  const prepareUrl = buildFlightDeckPgUrl(params.backendBaseUrl, preparePath);
  const prepareBody = {
    file_name: params.fileName,
    content_type: params.contentType,
    size_bytes: params.content.byteLength
  };
  const prepareAuthorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url: prepareUrl,
    method: "POST",
    body: prepareBody
  });
  const prepareResponse = await fetchPgRequest(params, prepareUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: prepareAuthorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(prepareBody),
    signal: params.signal
  });
  if (!prepareResponse.ok) {
    const error = await parseTowerError(prepareResponse, "flightdeck_pg_storage_prepare");
    throw Object.assign(new Error(error.message), error);
  }
  const prepared = await prepareResponse.json();
  if (!prepared.object_id) {
    throw new Error("Flight Deck PG storage prepare did not return object_id");
  }
  const uploadPath = `/api/v4/storage/${encodeURIComponent(prepared.object_id)}`;
  const uploadUrl = buildFlightDeckPgUrl(params.backendBaseUrl, uploadPath);
  const uploadBody = { base64_data: Buffer.from(params.content).toString("base64") };
  const uploadAuthorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    workspaceId: params.workspaceId,
    botIdentity: params.botIdentity,
    url: uploadUrl,
    method: "PUT",
    body: uploadBody
  });
  const uploadResponse = await fetchPgRequest(params, uploadUrl, {
    method: "PUT",
    headers: {
      Accept: "application/json",
      Authorization: uploadAuthorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-workspace-id": params.workspaceId
    },
    body: JSON.stringify(uploadBody),
    signal: params.signal
  });
  if (!uploadResponse.ok) {
    const error = await parseTowerError(uploadResponse, "flightdeck_pg_storage_upload");
    throw Object.assign(new Error(error.message), error);
  }
  const completePath = `/api/v4/storage/${encodeURIComponent(prepared.object_id)}/complete`;
  const completeUrl = buildFlightDeckPgUrl(params.backendBaseUrl, completePath);
  const completeBody = {
    size_bytes: params.content.byteLength,
    sha256_hex: createHash2("sha256").update(params.content).digest("hex")
  };
  const completeAuthorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    workspaceId: params.workspaceId,
    botIdentity: params.botIdentity,
    url: completeUrl,
    method: "POST",
    body: completeBody
  });
  const completeResponse = await fetchPgRequest(params, completeUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: completeAuthorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-workspace-id": params.workspaceId
    },
    body: JSON.stringify(completeBody),
    signal: params.signal
  });
  if (!completeResponse.ok) {
    const error = await parseTowerError(completeResponse, "flightdeck_pg_storage_complete");
    throw Object.assign(new Error(error.message), error);
  }
  const completed = await completeResponse.json();
  return {
    ...prepared,
    ...completed,
    object_id: prepared.object_id
  };
}
async function createFlightDeckPgChannelDocument(params) {
  const content = buildFlightDeckPgDocumentContentBytes(params.body);
  const uploaded = await uploadFlightDeckPgStorageObject({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    backendBaseUrl: params.backendBaseUrl,
    workspaceId: params.workspaceId,
    appNpub: params.appNpub,
    botIdentity: params.botIdentity,
    fileName: buildFlightDeckPgDocumentFileName(params.title, params.channelId),
    contentType: FLIGHT_DECK_DOCUMENT_CONTENT_MIME,
    content,
    signal: params.signal
  });
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/channels/${encodeURIComponent(params.channelId)}/docs`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const requestBody = {
    title: params.title,
    storage_object_id: uploaded.object_id,
    ...params.summary !== undefined ? { summary: params.summary } : {},
    ...params.metadata ? { metadata: params.metadata } : {},
    ...params.originNotificationId ? { origin_notification_id: params.originNotificationId } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body: requestBody
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(requestBody),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_doc_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function fetchFlightDeckPgDocument(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/docs/${encodeURIComponent(params.documentId)}${params.includeBody ? "/body" : ""}`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, params.includeBody ? "flightdeck_pg_doc_body" : "flightdeck_pg_doc");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function updateFlightDeckPgDocument(params) {
  let storageObjectId = null;
  if (params.body !== undefined && params.body !== null) {
    if (!params.baseVersionId || !/^[0-9a-f]{64}$/i.test(params.baseBodySha256Hex ?? ""))
      throw new Error("Document body update requires its canonical base version and hash");
    const content = buildFlightDeckPgDocumentContentBytes(params.body);
    const uploaded = await uploadFlightDeckPgStorageObject({
      backendConnectionId: params.backendConnectionId,
      subscriptionId: params.subscriptionId,
      backendBaseUrl: params.backendBaseUrl,
      workspaceId: params.workspaceId,
      appNpub: params.appNpub,
      botIdentity: params.botIdentity,
      fileName: buildFlightDeckPgDocumentFileName(params.title, params.documentId),
      contentType: FLIGHT_DECK_DOCUMENT_CONTENT_MIME,
      content,
      signal: params.signal
    });
    storageObjectId = uploaded.object_id;
  }
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/docs/${encodeURIComponent(params.documentId)}`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const requestBody = {
    row_version: params.rowVersion,
    lease_token: params.leaseToken,
    ...params.title ? { title: params.title } : {},
    ...storageObjectId ? { storage_object_id: storageObjectId, base_version_id: params.baseVersionId, base_body_sha256_hex: params.baseBodySha256Hex } : {},
    ...params.summary !== undefined ? { summary: params.summary } : {},
    ...params.metadata ? { metadata: params.metadata } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "PATCH",
    body: requestBody
  });
  const response = await fetchPgRequest(params, url, {
    method: "PATCH",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(requestBody),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_doc_update");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
function decodeFlightDeckPgDocumentBody(result) {
  const body = result.body;
  if (!body || body.encoding !== "base64" || typeof body.base64_data !== "string")
    return null;
  return decodeFlightDeckPgDocumentContent(Buffer.from(body.base64_data, "base64").toString("utf8"));
}
async function fetchFlightDeckPgDocumentComments(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/docs/${encodeURIComponent(params.documentId)}/comments`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path, {
    limit: params.limit ?? 200,
    cursor: params.cursor ?? undefined
  });
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_doc_comments");
    throw Object.assign(new Error(error.message), error);
  }
  const payload = await response.json();
  validateCommentPage(payload);
  return {
    ...payload,
    comments: payload.comments,
    next_cursor: payload.next_cursor
  };
}
async function createFlightDeckPgDocumentComment(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/docs/${encodeURIComponent(params.documentId)}/comments`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const requestBody = {
    body: params.body,
    ...params.mentions?.length ? { mentions: params.mentions } : {},
    ...params.parentCommentId ? { parent_comment_id: params.parentCommentId } : {},
    ...params.metadata ? { metadata: params.metadata } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body: requestBody
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(requestBody),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_doc_comment_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function createFlightDeckPgAudioNote(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/channels/${encodeURIComponent(params.channelId)}/audio-notes`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = {
    storage_object_id: params.storageObjectId,
    mime_type: params.mimeType,
    ...params.title ? { title: params.title } : {},
    ...params.targetType && params.targetId ? { target_type: params.targetType, target_id: params.targetId } : {},
    ...params.threadId ? { thread_id: params.threadId } : {},
    ...params.durationSeconds !== undefined ? { duration_seconds: params.durationSeconds } : {},
    ...params.sizeBytes !== undefined ? { size_bytes: params.sizeBytes } : {},
    ...params.transcriptPreview ? { transcript_preview: params.transcriptPreview } : {},
    ...params.transcriptText ? { transcript_text: params.transcriptText } : {},
    ...params.transcriptStatus ? { transcript_status: params.transcriptStatus } : {},
    ...params.summary ? { summary: params.summary } : {},
    ...params.metadata ? { metadata: params.metadata } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_audio_note_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function createFlightDeckPgReaction(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/reactions`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = {
    target_type: params.targetType,
    target_id: params.targetId,
    emoji: params.emoji,
    ...params.metadata ? { metadata: params.metadata } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_reaction_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function fetchFlightDeckPgTask(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/tasks/${encodeURIComponent(params.taskId)}`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_task");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function createFlightDeckPgChannelTask(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/channels/${encodeURIComponent(params.channelId)}/tasks`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = {
    title: params.title,
    ...params.description !== undefined ? { description: params.description } : {},
    state: params.state ?? "new",
    priority: params.priority ?? "sand",
    ...params.threadId ? { thread_id: params.threadId } : {},
    ...params.metadata ? { metadata: params.metadata } : {},
    ...params.originNotificationId ? { origin_notification_id: params.originNotificationId } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_task_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function createFlightDeckPgTaskComment(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/tasks/${encodeURIComponent(params.taskId)}/comments`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = {
    body: params.body,
    ...params.mentions?.length ? { mentions: params.mentions } : {},
    ...params.clientRequestId ? { client_request_id: params.clientRequestId } : {},
    ...params.threadId ? { thread_id: params.threadId } : {},
    ...params.metadata ? { metadata: params.metadata } : {}
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_task_comment_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function fetchFlightDeckPgTaskComments(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/tasks/${encodeURIComponent(params.taskId)}/comments`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path, {
    limit: params.limit ?? 200,
    cursor: params.cursor ?? undefined
  });
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_task_comments");
    throw Object.assign(new Error(error.message), error);
  }
  const payload = await response.json();
  validateCommentPage(payload);
  return {
    ...payload,
    comments: payload.comments,
    next_cursor: payload.next_cursor
  };
}
async function acquireFlightDeckPgEditLease(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/edit-leases/acquire`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = {
    entity_type: params.entityType,
    entity_id: params.entityId,
    ttl_seconds: params.ttlSeconds ?? 120
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_edit_lease_acquire");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function updateFlightDeckPgTaskState(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/tasks/${encodeURIComponent(params.taskId)}/state`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = {
    state: params.state,
    row_version: params.rowVersion,
    lease_token: params.leaseToken
  };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_task_state_update");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
async function fetchFlightDeckPgWorkspaceMembers(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/members`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "GET"
  });
  const response = await fetchPgRequest(params, url, {
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_workspace_members");
    throw Object.assign(new Error(error.message), error);
  }
  const payload = await response.json();
  return {
    ...payload,
    members: Array.isArray(payload.members) ? payload.members : [],
    next_cursor: typeof payload.next_cursor === "string" ? payload.next_cursor : null
  };
}
async function assignFlightDeckPgTask(params) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(params.workspaceId)}/tasks/${encodeURIComponent(params.taskId)}/assignments`;
  const url = buildFlightDeckPgUrl(params.backendBaseUrl, path);
  const body = { actor_id: params.actorId };
  const authorization = await signFlightDeckPgBotRequest({
    backendConnectionId: params.backendConnectionId,
    subscriptionId: params.subscriptionId,
    botIdentity: params.botIdentity,
    url,
    method: "POST",
    body
  });
  const response = await fetchPgRequest(params, url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      Authorization: authorization,
      "Content-Type": "application/json",
      "x-flightdeck-pg-app-npub": params.appNpub
    },
    body: JSON.stringify(body),
    signal: params.signal
  });
  if (!response.ok) {
    const error = await parseTowerError(response, "flightdeck_pg_task_assignment_create");
    throw Object.assign(new Error(error.message), error);
  }
  return await response.json();
}
function inferDetailCode(stage, status, message) {
  const lowered = message.toLowerCase();
  if (stage === "workspace_key_register") {
    if (status === 403)
      return "workspace_access_denied";
    if (lowered.includes("conflict"))
      return "workspace_key_invalid";
  }
  if (stage === "group_key_fetch") {
    if (status === 403)
      return "group_membership_revoked";
    if (lowered.includes("epoch"))
      return "group_key_epoch_stale";
    if (lowered.includes("missing wrapped group keys"))
      return "group_key_missing";
  }
  if (stage === "stream_connect") {
    if (status === 403)
      return "sse_stream_forbidden";
    if (status === 401)
      return "workspace_key_invalid";
  }
  if (stage === "record_history") {
    if (status === 403)
      return "group_membership_revoked";
    if (status === 404)
      return "record_pull_not_found";
    if (lowered.includes("epoch"))
      return "group_key_epoch_stale";
  }
  if (lowered.includes("workspace key revoked"))
    return "workspace_key_revoked";
  if (lowered.includes("workspace key invalid"))
    return "workspace_key_invalid";
  if (lowered.includes("epoch"))
    return "group_key_epoch_stale";
  if (lowered.includes("group key"))
    return "group_key_missing";
  return null;
}
function fetchPgRequest(context, url, init) {
  if ("towerTransport" in context.botIdentity && context.botIdentity.towerTransport)
    return context.botIdentity.towerTransport.fetch(url, init);
  return fetchTowerRequest(url, init, context);
}
var AGENT_INSTRUCTION_SIGNATURE_PROTOCOL = "flightdeck_pg_message_instruction", AGENT_INSTRUCTION_SIGNATURE_KIND = 33358, FLIGHT_DECK_DOCUMENT_CONTENT_FORMAT = "document_content_v1", FLIGHT_DECK_DOCUMENT_CONTENT_MIME = "application/vnd.wingman.flightdeck.document-content+json";
var init_tower_client = __esm(() => {
  init_mention_signature();
  init_tower_transport_runtime();
  init_esm();
  init_yoke_bot_helpers();
});

// src/mcp/flightdeck-file-upload.ts
var SESSION_FILE_UPLOAD_MAX_BYTES;
var init_flightdeck_file_upload = __esm(() => {
  init_tower_client();
  SESSION_FILE_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
});

// src/flightdeck-pg/attachment-download.ts
import { createHash as createHash3 } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import { dirname as dirname4 } from "path";
async function downloadMessageAttachment(input) {
  const source = await input.readMessage();
  const message = source.message;
  if (!message || message.id !== input.messageId || message.workspace_id !== input.workspaceId || !Array.isArray(message.attachments)) {
    throw new Error("Source message is missing canonical identity/workspace/attachments; attachment was not downloaded.");
  }
  const attachment = message.attachments.find((value) => {
    if (!value || typeof value !== "object")
      return false;
    const record = value;
    return (record.storage_object_id ?? record.storageObjectId ?? record.object_id) === input.objectId;
  });
  if (!attachment)
    throw new Error("Storage object is not attached to the source message; read the authoritative thread and use its storage object ID.");
  const { bytes, contentType } = await input.readContent();
  const sha256 = createHash3("sha256").update(bytes).digest("hex");
  if (typeof attachment.sha256_hex === "string" && attachment.sha256_hex.toLowerCase() !== sha256)
    throw new Error("Attachment SHA-256 mismatch; output was not written.");
  if (typeof attachment.size_bytes === "number" && attachment.size_bytes !== bytes.byteLength)
    throw new Error("Attachment size mismatch; output was not written.");
  await mkdir(dirname4(input.outPath), { recursive: true });
  await writeFile(input.outPath, bytes, { flag: "wx", mode: 384 });
  return {
    ok: true,
    workspaceId: input.workspaceId,
    messageId: input.messageId,
    storageObjectId: input.objectId,
    outPath: input.outPath,
    contentType,
    sizeBytes: bytes.byteLength,
    sha256
  };
}
var init_attachment_download = () => {};

// src/flightdeck-pg/record-commands.ts
import { createHash as createHash4 } from "crypto";
import { mkdir as mkdir2, writeFile as writeFile2 } from "fs/promises";
import { dirname as dirname5 } from "path";
async function renameFlightDeckThread(request, workspaceId, threadId, title) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}`;
  const before = await request("GET", path);
  const rowVersion = Number(object(before.thread).row_version);
  if (!Number.isInteger(rowVersion) || rowVersion < 1)
    throw new Error("Thread rename requires thread.row_version from Tower.");
  const updated = await request("PATCH", path, undefined, { title, row_version: rowVersion });
  const expected = object(updated.thread);
  const readback = await request("GET", path);
  const actual = object(readback.thread);
  if (actual.id !== threadId || actual.title !== title || Number(actual.row_version) <= rowVersion || actual.row_version !== expected.row_version) {
    throw new Error("Thread rename readback did not match the saved title/version; inspect current thread state.");
  }
  return { ...updated, verified: true, thread: actual };
}
async function downloadFlightDeckFile(result, fileId, outPath) {
  const metadata = object(result.object);
  const encoded = metadata.base64_data;
  const digest = metadata.sha256_hex;
  const size = metadata.size_bytes;
  if (metadata.encoding !== "base64" || typeof encoded !== "string" || typeof digest !== "string" || !/^[a-f0-9]{64}$/i.test(digest) || typeof size !== "number" || !Number.isSafeInteger(size) || size < 0)
    throw new Error("File object is missing canonical bytes, size or SHA-256.");
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded || bytes.byteLength !== size || createHash4("sha256").update(bytes).digest("hex") !== digest.toLowerCase()) {
    throw new Error("File object bytes failed size/SHA-256 verification; output was not written.");
  }
  await mkdir2(dirname5(outPath), { recursive: true });
  await writeFile2(outPath, bytes, { flag: "wx" });
  return { ok: true, fileId, outPath, sizeBytes: size, sha256: digest.toLowerCase() };
}
var object = (value) => value && typeof value === "object" && !Array.isArray(value) ? value : {};
var init_record_commands = () => {};

// src/agent-chat/flightdeck-document-base.ts
function flightDeckDocumentBase(result) {
  const version = result.canonical_version;
  if (!version || !version.version_id || !/^[0-9a-f]{64}$/i.test(version.body_sha256_hex ?? "") || version.row_version !== result.doc?.row_version || version.storage_object_id !== result.doc?.storage_object_id) {
    throw new Error("Document update requires the matching canonical base version and body hash from Tower");
  }
  return { baseVersionId: version.version_id, baseBodySha256Hex: version.body_sha256_hex };
}

// src/flightdeck-pg/document-update-base.ts
function requireCapturedDocumentBase(input) {
  const value = input;
  if (!value || !Number.isInteger(value.row_version) || Number(value.row_version) < 1 || typeof value.base_version_id !== "string" || !value.base_version_id.trim() || typeof value.base_body_sha256_hex !== "string" || !/^[0-9a-f]{64}$/i.test(value.base_body_sha256_hex)) {
    throw new Error("Concurrent document update requires captured_base (row_version, base_version_id, base_body_sha256_hex) from the doc_get/doc show used to author this draft. Fetch and review the document before editing; never relabel an older draft with a newer base.");
  }
  return value;
}
function documentUpdateBase(current, captured) {
  if (captured !== undefined) {
    const value = requireCapturedDocumentBase(captured);
    return { rowVersion: value.row_version, baseVersionId: value.base_version_id, baseBodySha256Hex: value.base_body_sha256_hex };
  }
  return { rowVersion: Number(current.doc?.row_version), ...flightDeckDocumentBase(current) };
}
function capturedDocumentBase(current) {
  const base = flightDeckDocumentBase(current);
  return requireCapturedDocumentBase({
    row_version: current.doc?.row_version,
    base_version_id: base.baseVersionId,
    base_body_sha256_hex: base.baseBodySha256Hex
  });
}
var init_document_update_base = () => {};

// src/flightdeck-pg/context-tree.ts
class ContextTreeClient {
  request;
  sources;
  constructor(request, sources) {
    this.request = request;
    this.sources = sources;
  }
  path(workspace, scope, component) {
    contextRouteSchema.parse({ workspace_id: workspace, scope_id: scope });
    const prefix = `/api/v4/flightdeck-pg/workspaces/${workspace}/scopes/${scope}/context/components`;
    return component === undefined ? prefix : `${prefix}/${contextId(component)}`;
  }
  async pages(path, key, limit = 200) {
    contextPageSizeSchema.parse(limit);
    let cursor = null;
    let envelope = {};
    const rows = [];
    const seen = new Set;
    let pages = 0;
    do {
      envelope = await this.request("GET", path, { limit, cursor });
      if (!Array.isArray(envelope[key]) || !(envelope.next_cursor === null || typeof envelope.next_cursor === "string")) {
        throw new Error("Invalid context pagination envelope");
      }
      rows.push(...envelope[key]);
      pages++;
      cursor = envelope.next_cursor;
      if (cursor !== null) {
        if (!cursor || seen.has(cursor))
          throw new Error("Context pagination cursor did not advance");
        seen.add(cursor);
      }
    } while (cursor !== null);
    return { ...envelope, rows, complete: true, pages_read: pages };
  }
  async list(workspace, scope, limit) {
    const { rows, ...envelope } = await this.pages(this.path(workspace, scope), "components", limit);
    return { ...envelope, components: rows, next_cursor: null };
  }
  async references(workspace, scope, component, limit) {
    const { rows, ...envelope } = await this.pages(`${this.path(workspace, scope, component)}/references`, "references", limit);
    return { ...envelope, references: rows, next_cursor: null };
  }
  async read(workspace, scope, component) {
    contextId(component);
    const { components, ...envelope } = await this.list(workspace, scope);
    const selected = components.find((row) => row.id === component);
    if (!selected)
      throw new FlightDeckPgResponseError(404, { error: "Context unavailable", code: "context_not_found", identity: envelope.identity }, "context read");
    return { ...envelope, component: selected };
  }
  async pathTo(workspace, scope, component) {
    contextId(component);
    const { components, ...envelope } = await this.list(workspace, scope);
    const byId = new Map(components.map((row) => [row.id, row]));
    const selected = byId.get(component);
    if (!selected)
      throw new FlightDeckPgResponseError(404, { error: "Context unavailable", code: "context_not_found", identity: envelope.identity }, "context path");
    const path = [];
    const seen = new Set;
    let row = selected;
    while (row) {
      if (seen.has(row.id))
        throw new Error("Context hierarchy contains a cycle");
      seen.add(row.id);
      path.unshift(row);
      if (row.parent_id === null)
        break;
      row = byId.get(row.parent_id);
      if (!row)
        throw new Error("Context ancestor is missing; reload the scope before continuing");
    }
    return { ...envelope, path, siblings: components.filter((row) => row.parent_id === selected.parent_id && row.id !== selected.id), children: components.filter((row) => row.parent_id === selected.id) };
  }
  async reference(workspace, scope, component, referenceId) {
    contextId(referenceId);
    const result = await this.references(workspace, scope, component);
    const reference = result.references.find((row) => row.id === referenceId);
    if (!reference || reference.resolution.status === "unavailable")
      return { identity: result.identity, status: "unavailable" };
    if (reference.target_type === "artifact")
      return {
        identity: result.identity,
        status: "external",
        descriptor: reference.target,
        url: artifactContextUrl(reference.target),
        version_policy: "latest",
        access_checked: false
      };
    try {
      const source = await this.sources[reference.target_type](workspace, contextId(reference.target.record_id));
      return { identity: result.identity, status: "available", source };
    } catch (error) {
      if ((error instanceof FlightDeckPgResponseError || error instanceof Error && ("status" in error)) && [403, 404].includes(Number(error.status)))
        return { identity: result.identity, status: "unavailable" };
      throw error;
    }
  }
  async create(workspace, scope, input) {
    return await this.request("POST", this.path(workspace, scope), undefined, contextCreateSchema.parse(input));
  }
  async update(workspace, scope, component, input) {
    return await this.request("PATCH", this.path(workspace, scope, component), undefined, contextUpdateSchema.parse(input));
  }
  async link(workspace, scope, component, input) {
    return await this.request("POST", `${this.path(workspace, scope, component)}/references`, undefined, contextLinkSchema.parse(input));
  }
  async unlink(workspace, scope, component, reference, expectedRowVersion) {
    const expected_row_version = contextVersionSchema.parse(expectedRowVersion);
    return await this.request("DELETE", `${this.path(workspace, scope, component)}/references/${contextId(reference)}`, undefined, { expected_row_version });
  }
  async deletePreview(workspace, scope, component) {
    return await this.request("GET", `${this.path(workspace, scope, component)}/delete-preview`);
  }
  async confirmedDelete(workspace, scope, component, input) {
    const { confirmation_token } = contextDeleteSchema.parse(input);
    return await this.request("POST", `${this.path(workspace, scope, component)}/delete`, undefined, { confirmation_token });
  }
}
var init_context_tree = __esm(() => {
  init_context_contract();
  init_response_error();
});

// src/flightdeck-pg/document-edit-lease.ts
import { randomUUID as randomUUID5 } from "crypto";
async function acquireDocumentEditLease(workspaceId, documentId, request, beforeConcurrentAcquire) {
  const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/edit-leases`;
  const inspection = await request("GET", path, { entity_type: "document", entity_id: documentId });
  const concurrent = Array.isArray(inspection.document_edit_protocols) && inspection.document_edit_protocols.includes(concurrentProtocol);
  if (concurrent)
    beforeConcurrentAcquire?.();
  const editorSessionId = concurrent ? randomUUID5() : undefined;
  const result = await request("POST", `${path}/acquire`, undefined, {
    entity_type: "document",
    entity_id: documentId,
    ttl_seconds: 120,
    ...concurrent ? { document_edit_protocol: concurrentProtocol, editor_session_id: editorSessionId } : {}
  });
  if (concurrent && (result.document_edit_protocol !== concurrentProtocol || result.lease?.editor_session_id !== editorSessionId)) {
    throw new Error("Tower did not confirm the negotiated concurrent document protocol and editor session; document update refused.");
  }
  const token = result.lease?.lease_token;
  if (typeof token !== "string" || !token.trim()) {
    throw new Error("Flight Deck PG edit lease acquire did not return lease_token.");
  }
  return token;
}
var concurrentProtocol = "document_concurrent_edit_v1";
var init_document_edit_lease = () => {};

// src/flightdeck-pg/thread-history.ts
import { isDeepStrictEqual } from "util";
async function readFlightDeckHistory(input) {
  const limit = input.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error("Flight Deck history limit must be a page size from 1 to 500");
  }
  const effectiveTranscript = Boolean(input.threadId);
  const messages = [];
  const seenCursors = new Set;
  let cursor = null;
  let firstPage;
  for (let pagesRead = 1;pagesRead <= maxHistoryPages; pagesRead += 1) {
    const page = await fetchFlightDeckPgChannelMessages({
      ...input,
      limit,
      cursor,
      effectiveTranscript,
      strictPagination: true
    });
    if (effectiveTranscript && page.effective_transcript !== true) {
      throw new Error("Tower did not confirm effective transcript history; recovery is incomplete");
    }
    if (firstPage && (page.effective_transcript !== firstPage.effective_transcript || !isDeepStrictEqual(page.cursor_semantics, firstPage.cursor_semantics))) {
      throw new Error("Tower history semantics changed between pages; recovery is incomplete");
    }
    firstPage ??= page;
    messages.push(...page.messages);
    if (page.next_cursor === null) {
      return {
        ...firstPage,
        messages,
        next_cursor: null,
        complete: true,
        page_size: limit,
        pages_read: pagesRead
      };
    }
    if (seenCursors.has(page.next_cursor)) {
      throw new Error("Tower repeated a history cursor; recovery is incomplete");
    }
    seenCursors.add(page.next_cursor);
    cursor = page.next_cursor;
  }
  throw new Error(`Tower history exceeded ${maxHistoryPages} pages; recovery is incomplete`);
}
var maxHistoryPages = 1e4;
var init_thread_history = __esm(() => {
  init_tower_client();
});

// src/flightdeck-pg/remote-tower-transport.ts
function remoteTowerTransport(context) {
  const call = (action, input, signal) => callCapabilityBroker("/api/mcp/wingman/flightdeck", { action, ...input }, (() => {
    const current = context();
    const fetchImpl = current.fetch ?? globalThis.fetch;
    return { ...current, fetch: Object.assign((url, init) => fetchImpl(url, { ...init, signal }), fetchImpl) };
  })());
  return {
    prepare: async (url, method, headers) => {
      const response = await call("transport_prepare", {
        url,
        ...method ? { method } : {},
        ...headers ? { headers: [...new Headers(headers)] } : {}
      });
      if (typeof response.url !== "string")
        throw new Error("Host omitted the approved Tower request target");
      return response.url;
    },
    fetch: async (url, init = {}) => {
      init.signal?.throwIfAborted();
      const bytes = init.body == null ? null : new Uint8Array(await new Response(init.body).arrayBuffer());
      const response = await call("transport_request", {
        url: url.toString(),
        method: init.method ?? "GET",
        headers: [...new Headers(init.headers)],
        bodyBase64: bytes === null ? null : Buffer.from(bytes).toString("base64")
      }, init.signal);
      init.signal?.throwIfAborted();
      return new Response(response.bodyBase64 == null ? null : Buffer.from(String(response.bodyBase64), "base64"), {
        status: Number(response.status),
        headers: response.headers
      });
    }
  };
}
var init_remote_tower_transport = __esm(() => {
  init_capability_client();
});

// src/flightdeck-pg/client.ts
import { mkdir as mkdir3, writeFile as writeFile3 } from "fs/promises";
import { createHash as createHash5 } from "crypto";
import { basename, dirname as dirname6, parse as parse5, relative, sep } from "path";
function createBotIdentityFromSecret(secretKey) {
  const botPubkeyHex = getPublicKey(secretKey);
  return {
    botSecret: secretKey,
    botPubkeyHex,
    botNpub: nip19_exports.npubEncode(botPubkeyHex)
  };
}
function createBotIdentityFromCapability(input) {
  const currentContext = () => ({
    wingmanUrl: input.useSessionEnvironment === false ? input.wingmanUrl : Bun.env.WINGMAN_BROKER_URL?.trim() || input.wingmanUrl,
    sessionId: input.sessionId,
    capabilityToken: input.useSessionEnvironment === false ? input.capabilityToken : Bun.env.WINGMAN_CAPABILITY?.trim() || input.capabilityToken,
    fetch: input.fetchImpl
  });
  return {
    ...input.useHostTransport ? { towerTransport: remoteTowerTransport(currentContext) } : {},
    botNpub: input.botNpub,
    botPubkeyHex: input.botPubkeyHex,
    signNip98: async ({ url, method, body }) => {
      const bodyHash = body === undefined || body === null ? undefined : hashRequestBody(body);
      const result = await callCapabilityBroker("/api/mcp/capabilities/nip98", { url, method, bodyHash }, currentContext());
      if (result.signedBy !== input.botNpub) {
        throw new Error("Capability broker identity does not match BOT_NPUB for this session.");
      }
      return result.token;
    },
    signNostrEvent: async (event) => {
      const result = await callCapabilityBroker("/api/mcp/capabilities/nostr-event", { event }, currentContext());
      if (result.event.pubkey !== input.botPubkeyHex) {
        throw new Error("Capability broker event identity does not match BOT_PUBKEY_HEX for this session.");
      }
      return result.event;
    }
  };
}
function hashRequestBody(body) {
  const hash = createHash5("sha256");
  if (typeof body === "string")
    return hash.update(body).digest("hex");
  if (body instanceof Uint8Array)
    return hash.update(body).digest("hex");
  if (body instanceof ArrayBuffer)
    return hash.update(new Uint8Array(body)).digest("hex");
  if (ArrayBuffer.isView(body)) {
    return hash.update(new Uint8Array(body.buffer, body.byteOffset, body.byteLength)).digest("hex");
  }
  return hash.update(JSON.stringify(body)).digest("hex");
}
function resolveFlightDeckPgConfig(input) {
  const towerUrlRaw = (input.towerUrl || Bun.env.TOWER_URL || Bun.env.FLIGHTDECK_TOWER_URL || "").trim();
  if (!towerUrlRaw) {
    throw new Error("Missing Flight Deck PG Tower URL. Pass --tower-url or set TOWER_URL/FLIGHTDECK_TOWER_URL from the active Flight Deck PG dispatch context.");
  }
  const towerUrl = normaliseBackendBaseUrl(towerUrlRaw);
  const wingmanUrlRaw = (input.wingmanUrl || Bun.env.WINGMAN_URL || "").trim();
  const wingmanUrl = wingmanUrlRaw ? normaliseBackendBaseUrl(wingmanUrlRaw) : "";
  const appNpub = (input.appNpub || Bun.env.FLIGHTDECK_APP_NPUB || "").trim();
  if (!appNpub) {
    throw new Error("Missing Flight Deck app npub. Pass --app-npub or set FLIGHTDECK_APP_NPUB from the active Flight Deck PG dispatch context; do not use the bot npub.");
  }
  const sessionId = input.sessionId ?? Bun.env.SESSION_ID ?? null;
  const useBotCrypto = input.botCrypto === true;
  let botIdentity;
  if (useBotCrypto) {
    const capabilityToken = (Bun.env.WINGMAN_CAPABILITY || "").trim();
    const botNpub = (Bun.env.BOT_NPUB || "").trim();
    const botPubkeyHex = (Bun.env.BOT_PUBKEY_HEX || "").trim();
    if (!wingmanUrl || !sessionId || !capabilityToken || !botNpub || !botPubkeyHex) {
      throw new Error("Flight Deck --bot-crypto requires WINGMAN_URL, SESSION_ID, WINGMAN_CAPABILITY, BOT_NPUB, and BOT_PUBKEY_HEX from an agent session.");
    }
    botIdentity = createBotIdentityFromCapability({
      useHostTransport: Boolean(objectValue(input.initialContext?.workspace).subscriptionId),
      wingmanUrl,
      sessionId,
      capabilityToken,
      botNpub,
      botPubkeyHex,
      fetchImpl: input.fetchImpl
    });
  } else {
    if (!input.secretKey) {
      throw new Error("Missing operator signing key. Agent sessions use brokered Flight Deck auth automatically; operators may provide --key or WINGMAN_NSEC.");
    }
    botIdentity = createBotIdentityFromSecret(input.secretKey);
  }
  return {
    towerUrl,
    subscriptionId: stringValue(objectValue(input.initialContext?.workspace).subscriptionId),
    wingmanUrl,
    appNpub,
    botIdentity,
    sessionId,
    initialContext: input.initialContext,
    fetchImpl: input.fetchImpl
  };
}

class FlightDeckPgClient {
  config;
  fetchImpl;
  contextTree;
  constructor(config) {
    this.config = config;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.contextTree = new ContextTreeClient(this.signedJson.bind(this), {
      doc: async (workspace, id) => {
        const result = await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${workspace}/docs/${id}/body`);
        return { ...result, body_text: decodeFlightDeckPgDocumentBody(result) };
      },
      file: (workspace, id) => this.showFile(workspace, id, true),
      task: (workspace, id) => this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${workspace}/tasks/${id}`)
    });
  }
  async context() {
    if (this.config.initialContext)
      return this.config.initialContext;
    if (!this.config.sessionId) {
      return {
        mode: "flightdeck_pg",
        context_available: false,
        reason: "SESSION_ID is not set; pass explicit --workspace/--channel/--thread/--task flags.",
        towerUrl: this.config.towerUrl,
        wingmanUrl: Bun.env.WINGMAN_BROKER_URL?.trim() || this.config.wingmanUrl,
        actor: {
          bot_npub: this.config.botIdentity.botNpub,
          bot_pubkey_hex: this.config.botIdentity.botPubkeyHex
        }
      };
    }
    return await this.callWingmanHelper("context");
  }
  async status() {
    return {
      ok: true,
      mode: "flightdeck_pg",
      towerUrl: this.config.towerUrl,
      wingmanUrl: this.config.wingmanUrl,
      appNpub: this.config.appNpub,
      botNpub: this.config.botIdentity.botNpub,
      sessionId: this.config.sessionId ?? null
    };
  }
  async listWorkspaces() {
    return await this.signedJson("GET", "/api/v4/flightdeck-pg/workspaces");
  }
  async listPersonalWapps(workspaceId, input = {}) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/personal-wapps`, {
      owner_npub: input.ownerNpub,
      include_archived: input.includeArchived ? "true" : undefined,
      limit: input.limit
    });
  }
  async createPersonalWapp(workspaceId, payload) {
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/personal-wapps`, undefined, payload);
  }
  async updatePersonalWapp(workspaceId, personalWappId, payload) {
    return await this.signedJson("PATCH", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/personal-wapps/${encodeURIComponent(personalWappId)}`, undefined, payload);
  }
  async archivePersonalWapp(workspaceId, personalWappId) {
    return await this.signedJson("DELETE", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/personal-wapps/${encodeURIComponent(personalWappId)}`);
  }
  async showWorkspace(workspaceId) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/descriptor`);
  }
  async workspaceMe(workspaceId) {
    return await fetchFlightDeckPgWorkspaceMe(this.base({ workspaceId }));
  }
  async listScopes(workspaceId) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/scopes`);
  }
  async scopeGrants(workspaceId, scopeId) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(scopeId)}/grants`);
  }
  async listGroups(workspaceId) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/groups`);
  }
  async showScope(workspaceId, scopeId) {
    const scopes = await this.listScopes(workspaceId);
    const scope = scopes.scopes?.find((entry) => entry.id === scopeId);
    if (!scope)
      throw new MissingFlightDeckPgRouteError({
        method: "GET",
        path: "/api/v4/flightdeck-pg/workspaces/{workspaceId}/scopes/{scopeId}",
        auth: "NIP-98 actor must be a workspace member with scope.read or readable channel grants.",
        request: { path: { workspaceId, scopeId } },
        response: { identity: "FlightDeckPgIdentity", scope: "FlightDeckPgScope" },
        note: "Tower currently exposes scope list but no single scope read endpoint; CLI filters list output when possible."
      });
    return { scope };
  }
  async listChannels(workspaceId, scopeId, limit) {
    return await fetchFlightDeckPgScopeChannels({ ...this.base({ workspaceId }), scopeId, limit });
  }
  async showChannel(workspaceId, channelId) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(channelId)}`);
  }
  async listThreads(workspaceId, channelId, limit, cursor) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(channelId)}/threads`, { limit, cursor });
  }
  async renameThread(workspaceId, threadId, title) {
    return renameFlightDeckThread(this.signedJson.bind(this), workspaceId, threadId, title);
  }
  async readThread(workspaceId, channelId, threadId, limit) {
    return await readFlightDeckHistory({ ...this.base({ workspaceId }), channelId, threadId, limit });
  }
  async listChannelMessages(workspaceId, channelId, input = {}) {
    return await fetchFlightDeckPgChannelMessages({
      ...this.base({ workspaceId }),
      channelId,
      cursor: input.cursor,
      limit: input.limit
    });
  }
  async reply(workspaceId, channelId, threadId, body, mentions = [], createThread) {
    return await createFlightDeckPgChannelMessage({ ...this.base({ workspaceId }), channelId, threadId, ...withCliMentions(body, mentions), createThread });
  }
  async listTasks(workspaceId, input) {
    if (input.channelId) {
      return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(input.channelId)}/tasks`, { limit: input.limit, cursor: input.cursor });
    }
    if (input.scopeId) {
      if (input.cursor)
        throw new Error("Scope task listing does not support cursor pagination; use a channel.");
      return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/scopes/${encodeURIComponent(input.scopeId)}/tasks`, { limit: input.limit });
    }
    throw new MissingFlightDeckPgRouteError({
      method: "GET",
      path: "/api/v4/flightdeck-pg/workspaces/{workspaceId}/tasks",
      auth: "NIP-98 actor must be a workspace member; response filters to task.read-visible channels.",
      request: { query: { limit: "number?" } },
      response: { identity: "FlightDeckPgIdentity", tasks: ["FlightDeckPgTask"], next_cursor: "string|null" },
      note: "Tower currently lists tasks by channel or scope only. Pass --channel or --scope until workspace task rollup exists."
    });
  }
  async showTask(workspaceId, taskId) {
    return await fetchFlightDeckPgTask(this.base({ workspaceId, taskId }));
  }
  async createTask(workspaceId, channelId, input) {
    return await createFlightDeckPgChannelTask({ ...this.base({ workspaceId }), channelId, ...input });
  }
  async patchTask(workspaceId, taskId, payload) {
    return await this.signedJson("PATCH", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(taskId)}`, undefined, payload);
  }
  async moveTask(workspaceId, taskId, destinationChannelId, destinationScopeId) {
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/tasks/${encodeURIComponent(taskId)}/move`, undefined, {
      destination_channel_id: destinationChannelId,
      ...destinationScopeId ? { destination_scope_id: destinationScopeId } : {}
    });
  }
  async updateTaskState(workspaceId, taskId, state) {
    const taskResult = await this.showTask(workspaceId, taskId);
    const task = taskResult.task;
    const rowVersion = Number(task?.row_version);
    if (!Number.isInteger(rowVersion) || rowVersion < 1)
      throw new Error("Flight Deck PG task state update requires task.row_version from task show response.");
    const leaseResult = await acquireFlightDeckPgEditLease({ ...this.base({ workspaceId }), entityType: "task", entityId: taskId });
    const leaseToken = String(leaseResult.lease?.lease_token || "");
    if (!leaseToken)
      throw new Error("Flight Deck PG edit lease acquire did not return lease_token.");
    return await updateFlightDeckPgTaskState({ ...this.base({ workspaceId, taskId }), state, rowVersion, leaseToken });
  }
  async listTaskComments(workspaceId, taskId, limit, cursor, all = false) {
    return await readCommentPages((next) => fetchFlightDeckPgTaskComments({ ...this.base({ workspaceId, taskId }), limit, cursor: next }), { cursor, all });
  }
  async commentTask(workspaceId, taskId, body, threadId, mentions = []) {
    return await createFlightDeckPgTaskComment({ ...this.base({ workspaceId, taskId }), ...withCliMentions(body, mentions), threadId });
  }
  async assignTask(workspaceId, taskId, actorId) {
    return await assignFlightDeckPgTask({ ...this.base({ workspaceId, taskId }), actorId });
  }
  async listDocs(workspaceId, channelId, limit, cursor) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(channelId)}/docs`, { limit, cursor });
  }
  async createDoc(workspaceId, channelId, title, body) {
    return await createFlightDeckPgChannelDocument({ ...this.base({ workspaceId }), channelId, title, body });
  }
  async showDoc(workspaceId, documentId, includeBody) {
    const result = await fetchFlightDeckPgDocument({ ...this.base({ workspaceId }), documentId, includeBody });
    return { ...result, captured_base: result.canonical_version ? capturedDocumentBase(result) : null, ...includeBody ? { body_text: decodeFlightDeckPgDocumentBody(result) } : {} };
  }
  async updateDoc(workspaceId, documentId, body, capturedBase) {
    if (capturedBase !== undefined)
      requireCapturedDocumentBase(capturedBase);
    const current = await fetchFlightDeckPgDocument({ ...this.base({ workspaceId }), documentId });
    const doc = current.doc;
    const rowVersion = Number(doc?.row_version);
    if (!Number.isInteger(rowVersion) || rowVersion < 1)
      throw new Error("Flight Deck PG doc update requires doc.row_version from doc show response.");
    const leaseToken = await acquireDocumentEditLease(workspaceId, documentId, (method, path, query, payload) => this.signedJson(method, path, query, payload), () => {
      requireCapturedDocumentBase(capturedBase);
    });
    return await updateFlightDeckPgDocument({ ...this.base({ workspaceId }), documentId, title: doc?.title ?? undefined, body, leaseToken, ...documentUpdateBase(current, capturedBase) });
  }
  async moveDoc(workspaceId, documentId, destinationChannelId, destinationScopeId) {
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/docs/${encodeURIComponent(documentId)}/move`, undefined, {
      destination_channel_id: destinationChannelId,
      ...destinationScopeId ? { destination_scope_id: destinationScopeId } : {}
    });
  }
  async listDocComments(workspaceId, documentId, limit, cursor, all = false) {
    return await readCommentPages((next) => fetchFlightDeckPgDocumentComments({ ...this.base({ workspaceId }), documentId, limit, cursor: next }), { cursor, all });
  }
  async replyDoc(workspaceId, documentId, body, parentCommentId, mentions = []) {
    return await createFlightDeckPgDocumentComment({ ...this.base({ workspaceId }), documentId, ...withCliMentions(body, mentions), parentCommentId });
  }
  async downloadDoc(workspaceId, documentRef, outPath, input = {}) {
    const documentId = extractFlightDeckDocumentId(documentRef);
    if (!documentId)
      throw new Error(`Could not extract Flight Deck document id from ${documentRef}`);
    const result = await this.showDoc(workspaceId, documentId, true);
    const doc = objectValue(result.doc);
    const title = stringValue(doc.title) ?? documentId;
    let body = typeof result.body_text === "string" ? result.body_text : "";
    const downloadedStorage = [];
    if (input.downloadStorage !== false) {
      const replaced = await this.downloadStorageReferences(workspaceId, body, outPath);
      body = replaced.body;
      downloadedStorage.push(...replaced.downloads);
    }
    const commentsResult = input.includeComments === false ? { comments: [] } : await this.listDocComments(workspaceId, documentId, 500, null, true);
    const comments = commentsResult.comments.map((comment) => ({ ...comment }));
    const markdown = buildDownloadedDocumentMarkdown({
      documentId,
      title,
      rowVersion: doc.row_version ?? doc.rowVersion ?? null,
      body,
      comments
    });
    await mkdir3(dirname6(outPath), { recursive: true });
    await writeFile3(outPath, markdown, "utf8");
    return {
      ok: true,
      documentId,
      title,
      outPath,
      comments: comments.length,
      storageDownloads: downloadedStorage
    };
  }
  async listFiles(workspaceId, channelId, limit, cursor) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(channelId)}/files`, { limit, cursor });
  }
  async uploadFile(workspaceId, channelId, path, contentType) {
    const file = Bun.file(path);
    const content = new Uint8Array(await file.arrayBuffer());
    const uploaded = await uploadFlightDeckPgStorageObject({
      ...this.base({ workspaceId }),
      fileName: basename(path),
      contentType: contentType || file.type || "application/octet-stream",
      content
    });
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/channels/${encodeURIComponent(channelId)}/files`, undefined, {
      storage_object_id: uploaded.object_id,
      display_name: basename(path)
    });
  }
  async showFile(workspaceId, fileId, includeObject = false) {
    const suffix = includeObject ? "/object" : "";
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/files/${encodeURIComponent(fileId)}${suffix}`);
  }
  async downloadFile(workspaceId, fileId, outPath) {
    return downloadFlightDeckFile(await this.showFile(workspaceId, fileId, true), fileId, outPath);
  }
  async fileBlossom(workspaceId, fileId, action, versionId) {
    if (action !== "status" && !versionId)
      throw new Error("An explicit --version is required for publication changes.");
    const base = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/files/${encodeURIComponent(fileId)}`;
    const path = action === "status" ? `${base}/blossom` : `${base}/versions/${encodeURIComponent(versionId)}/blossom`;
    return await this.signedJson(action === "status" ? "GET" : action === "publish" ? "PUT" : "DELETE", path, undefined, action === "publish" ? {} : undefined);
  }
  async showMessage(workspaceId, messageId) {
    return this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/messages/${encodeURIComponent(messageId)}`);
  }
  async downloadAttachment(workspaceId, messageId, objectId, outPath) {
    return downloadMessageAttachment({
      workspaceId,
      messageId,
      objectId,
      outPath,
      readMessage: () => this.showMessage(workspaceId, messageId),
      readContent: () => this.downloadStorageObjectContent(workspaceId, objectId)
    });
  }
  async attachmentBlossom(workspaceId, messageId, storageObjectId, action) {
    const path = `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(storageObjectId)}/blossom`;
    if (action === "status")
      return await this.signedJson("GET", path);
    if (action === "unpublish")
      return await this.signedJson("DELETE", path);
    const status = await this.signedJson("GET", path);
    if (!status.attachment?.available || !status.attachment.sha256_hex)
      throw new FlightDeckPgResponseError(409, { code: "storage_unavailable", error: "Attachment bytes are incomplete or unavailable" }, "Attachment publication");
    return await this.signedJson("PUT", path, undefined, {
      public: true,
      expected_link_id: status.attachment.link_id,
      expected_sha256: status.attachment.sha256_hex
    });
  }
  async createAudio(workspaceId, channelId, path, contentType) {
    const file = Bun.file(path);
    const content = new Uint8Array(await file.arrayBuffer());
    const mimeType = contentType || file.type || "application/octet-stream";
    const uploaded = await uploadFlightDeckPgStorageObject({
      ...this.base({ workspaceId }),
      fileName: basename(path),
      contentType: mimeType,
      content
    });
    return await createFlightDeckPgAudioNote({
      ...this.base({ workspaceId }),
      channelId,
      storageObjectId: uploaded.object_id,
      mimeType,
      title: basename(path),
      sizeBytes: content.byteLength
    });
  }
  async createReaction(workspaceId, target, emoji) {
    const [targetType, targetId] = target.includes(":") ? target.split(":", 2) : ["", target];
    if (!targetType || !targetId)
      throw new Error("--target must use <target-type>:<target-id>, for example message:<id>");
    return await createFlightDeckPgReaction({ ...this.base({ workspaceId }), targetType, targetId, emoji: normalizeEmoji(emoji) });
  }
  async pollEvents(workspaceId, cursor, limit) {
    return await fetchFlightDeckPgEvents({ ...this.base({ workspaceId }), cursor, limit });
  }
  async listMembers(workspaceId) {
    return await fetchFlightDeckPgWorkspaceMembers(this.base({ workspaceId }));
  }
  async listWorkrooms(workspaceId, input = {}) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms`, {
      scope_id: input.scopeId,
      channel_id: input.channelId,
      status: input.status,
      limit: input.limit
    });
  }
  async searchWorkrooms(workspaceId, input = {}) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/search`, {
      q: input.query,
      scope_id: input.scopeId,
      channel_id: input.channelId,
      limit: input.limit
    });
  }
  async showWorkroom(workspaceId, workroomId, limit) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}`, { limit });
  }
  async listWorkroomEvents(workspaceId, workroomId, limit) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}/events`, { limit });
  }
  async appendWorkroomEvent(workspaceId, workroomId, input) {
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}/events`, undefined, {
      event_type: input.eventType,
      ...input.title ? { title: input.title } : {},
      ...input.body ? { body: input.body } : {},
      ...input.targetType ? { target_type: input.targetType } : {},
      ...input.targetRef ? { target_ref: input.targetRef } : {},
      ...input.visibility ? { visibility: input.visibility } : {},
      ...input.payload ? { payload: input.payload } : {}
    });
  }
  async listWorkroomLinks(workspaceId, workroomId, limit) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}/links`, { limit });
  }
  async appendWorkroomLink(workspaceId, workroomId, input) {
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}/links`, undefined, {
      link_type: input.linkType,
      target_type: input.targetType,
      ...input.targetId ? { target_id: input.targetId } : {},
      ...input.externalUrl ? { external_url: input.externalUrl } : {},
      ...input.label ? { label: input.label } : {},
      ...input.status ? { status: input.status } : {},
      ...input.metadata ? { metadata: input.metadata } : {}
    });
  }
  async listApprovals(workspaceId, input = {}) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/approvals`, {
      target_type: input.targetType,
      target_id: input.targetId,
      action: input.action,
      status: input.status,
      limit: input.limit
    });
  }
  async showApproval(workspaceId, approvalId) {
    return await this.signedJson("GET", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/approvals/${encodeURIComponent(approvalId)}`);
  }
  async requestProductionMergeApproval(workspaceId, workroomId, input) {
    const metadata = {
      ...input.metadata ?? {},
      ...input.repo ? { repo: input.repo } : {},
      ...input.fromBranch ? { from_branch: input.fromBranch } : {},
      to_branch: input.toBranch,
      commit: input.commit,
      ...input.previewUrl ? { preview_url: input.previewUrl } : {},
      ...input.validationEvidence?.length ? { validation_evidence: input.validationEvidence } : {}
    };
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}/approvals`, undefined, {
      action: "production_merge",
      ...input.title ? { title: input.title } : {},
      ...input.summary ? { summary: input.summary } : {},
      ...input.reviewerNpub ? { reviewer_npub: input.reviewerNpub } : {},
      metadata
    });
  }
  async checkProductionMergeApproval(workspaceId, workroomId, input) {
    return await this.signedJson("POST", `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}/workrooms/${encodeURIComponent(workroomId)}/production-merge/check`, undefined, {
      ...input.repo ? { repo: input.repo } : {},
      to_branch: input.toBranch,
      commit: input.commit
    });
  }
  base(extra) {
    return {
      backendConnectionId: this.config.backendConnectionId,
      subscriptionId: this.config.subscriptionId,
      backendBaseUrl: this.config.towerUrl,
      workspaceId: extra.workspaceId,
      taskId: extra.taskId ?? "",
      appNpub: this.config.appNpub,
      botIdentity: this.config.botIdentity
    };
  }
  async callWingmanHelper(action, params = {}) {
    if (!this.config.wingmanUrl) {
      throw new Error("Missing Wingman URL for Flight Deck PG dispatch context. Pass --url or set WINGMAN_URL.");
    }
    if (!this.config.sessionId || !("signNip98" in this.config.botIdentity)) {
      throw new Error("Flight Deck dispatch context requires a brokered agent session capability.");
    }
    return await callCapabilityBroker("/api/mcp/wingman/flightdeck", { action, ...params }, {
      wingmanUrl: this.config.wingmanUrl,
      sessionId: this.config.sessionId,
      capabilityToken: Bun.env.WINGMAN_CAPABILITY?.trim() ?? "",
      fetch: this.fetchImpl
    });
  }
  async signedJson(method, path, query, body) {
    const url = new URL(path, this.config.towerUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && String(value).trim())
        url.searchParams.set(key, String(value));
    }
    const authorization = await signFlightDeckPgBotRequest({
      backendConnectionId: this.config.backendConnectionId,
      subscriptionId: this.config.subscriptionId,
      botIdentity: this.config.botIdentity,
      url: url.toString(),
      method,
      body
    });
    const response = await this.fetchTower(url.toString(), {
      method,
      headers: {
        Accept: "application/json",
        Authorization: authorization,
        "x-flightdeck-pg-app-npub": this.config.appNpub,
        ...body !== undefined ? { "Content-Type": "application/json" } : {}
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    return await readJsonResponse(response, `${method} ${path}`);
  }
  async downloadStorageReferences(workspaceId, body, outPath) {
    const matches = Array.from(body.matchAll(/storage:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/gi));
    const uniqueIds = [...new Set(matches.map((match) => match[1]).filter((objectId) => Boolean(objectId)))];
    if (uniqueIds.length === 0)
      return { body, downloads: [] };
    const out = parse5(outPath);
    const assetsDir = `${out.dir ? `${out.dir}/` : ""}${out.name}.assets`;
    await mkdir3(assetsDir, { recursive: true });
    const replacements = new Map;
    const downloads = [];
    for (const objectId of uniqueIds) {
      const downloaded = await this.downloadStorageObject(workspaceId, objectId);
      const fileName = `${objectId}${extensionForContentType(downloaded.contentType)}`;
      const assetPath = `${assetsDir}/${fileName}`;
      await writeFile3(assetPath, downloaded.bytes);
      const relativePath = relative(dirname6(outPath), assetPath).split(sep).join("/");
      replacements.set(objectId, relativePath);
      downloads.push({
        objectId,
        path: assetPath,
        relativePath,
        contentType: downloaded.contentType,
        sizeBytes: downloaded.bytes.byteLength
      });
    }
    return {
      body: body.replace(/storage:\/\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/gi, (_match, objectId) => replacements.get(objectId) ?? _match),
      downloads
    };
  }
  async downloadStorageObject(workspaceId, objectId) {
    let response;
    try {
      response = await this.signedRaw("GET", `/api/v4/storage/${encodeURIComponent(objectId)}`, undefined, undefined, workspaceId);
    } catch (error) {
      try {
        return await this.downloadStorageObjectContent(workspaceId, objectId);
      } catch {
        throw error;
      }
    }
    const contentType = response.headers.get("content-type") ?? "application/octet-stream";
    if (contentType.includes("application/json")) {
      const payload = await response.json();
      const base64 = stringValue(payload.base64_data) ?? stringValue(objectValue(payload.body).base64_data) ?? stringValue(objectValue(payload.object).base64_data);
      const downloadUrl = stringValue(payload.download_url) ?? stringValue(payload.downloadUrl) ?? stringValue(objectValue(payload.object).download_url);
      const contentUrl = stringValue(payload.content_url) ?? stringValue(payload.contentUrl) ?? stringValue(objectValue(payload.object).content_url);
      if (base64) {
        return {
          bytes: new Uint8Array(Buffer.from(base64, "base64")),
          contentType: stringValue(payload.content_type) ?? stringValue(payload.contentType) ?? stringValue(objectValue(payload.body).content_type) ?? "application/octet-stream"
        };
      }
      if (downloadUrl) {
        const identity = this.config.botIdentity;
        const actual = new URL("towerTransport" in identity && identity.towerTransport ? await identity.towerTransport.prepare(new URL(`/api/v4/storage/${encodeURIComponent(objectId)}/content`, this.config.towerUrl).href, "GET", { "x-flightdeck-pg-workspace-id": workspaceId }) : await prepareTowerRequestUrl(this.config.towerUrl, this.config));
        if (actual.hostname.endsWith(".fips"))
          return this.downloadStorageObjectContent(workspaceId, objectId);
        const downloaded = await this.fetchImpl(downloadUrl);
        if (!downloaded.ok)
          throw new Error(`Storage download URL failed (${downloaded.status}): ${downloaded.statusText}`);
        return {
          bytes: new Uint8Array(await downloaded.arrayBuffer()),
          contentType: downloaded.headers.get("content-type") ?? "application/octet-stream"
        };
      }
      if (contentUrl) {
        return await this.downloadStorageObjectContent(workspaceId, objectId);
      }
      throw new Error(`Storage object ${objectId} JSON response did not include base64_data, download_url, or content_url.`);
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType
    };
  }
  async downloadStorageObjectContent(workspaceId, objectId) {
    const response = await this.signedRaw("GET", `/api/v4/storage/${encodeURIComponent(objectId)}/content`, undefined, undefined, workspaceId);
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") ?? "application/octet-stream"
    };
  }
  async signedRaw(method, path, query, body, workspaceId) {
    const url = new URL(path, this.config.towerUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null && String(value).trim())
        url.searchParams.set(key, String(value));
    }
    const authorization = await signFlightDeckPgBotRequest({
      backendConnectionId: this.config.backendConnectionId,
      subscriptionId: this.config.subscriptionId,
      workspaceId,
      botIdentity: this.config.botIdentity,
      url: url.toString(),
      method,
      body
    });
    const response = await this.fetchTower(url.toString(), {
      method,
      headers: {
        Accept: "*/*",
        Authorization: authorization,
        "x-flightdeck-pg-app-npub": this.config.appNpub,
        ...workspaceId ? { "x-flightdeck-pg-workspace-id": workspaceId } : {},
        ...body !== undefined ? { "Content-Type": "application/json" } : {}
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`${method} ${path} failed (${response.status}): ${text || response.statusText}`);
    }
    return response;
  }
  fetchTower(url, init) {
    const identity = this.config.botIdentity;
    if ("towerTransport" in identity && identity.towerTransport)
      return identity.towerTransport.fetch(url, init);
    return this.config.fetchImpl ? this.config.fetchImpl(url, init) : fetchTowerRequest(url, init, this.config);
  }
}
function extractFlightDeckDocumentId(reference) {
  const trimmed = reference.trim();
  const mention = trimmed.match(/mention:(?:document|doc):([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/i);
  if (mention?.[1])
    return mention[1];
  const scheme = trimmed.match(/flightdeck-(?:document|doc):\/\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})/i);
  if (scheme?.[1])
    return scheme[1];
  const path = trimmed.match(/\/docs?\/([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})(?:\b|[/?#])/i);
  if (path?.[1])
    return path[1];
  const bare = trimmed.match(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  return bare?.[0] ?? null;
}
function buildDownloadedDocumentMarkdown(input) {
  const lines = input.body.split(`
`);
  const inline = new Map;
  const trailing = [];
  for (const comment of input.comments) {
    const line = resolveCommentLine(comment);
    if (line && line >= 1 && line <= lines.length) {
      const existing = inline.get(line) ?? [];
      existing.push(comment);
      inline.set(line, existing);
    } else {
      trailing.push(comment);
    }
  }
  const output = [
    "<!--",
    "Local snapshot of Flight Deck document.",
    `Document ID: ${input.documentId}`,
    `Title: ${input.title}`,
    `Row version: ${input.rowVersion ?? ""}`,
    "-->",
    ""
  ];
  for (let index = 0;index < lines.length; index += 1) {
    output.push(lines[index] ?? "");
    for (const comment of inline.get(index + 1) ?? []) {
      output.push("", formatDownloadedComment(comment), "");
    }
  }
  if (trailing.length > 0) {
    output.push("", "---", "", "## Flight Deck Comments", "");
    for (const comment of trailing) {
      output.push(formatDownloadedComment(comment), "");
    }
  }
  return output.join(`
`).replace(/\n{4,}/g, `


`).trimEnd() + `
`;
}
function resolveCommentLine(comment) {
  const metadata = objectValue(comment.metadata);
  const anchor = objectValue(metadata.anchor ?? comment.anchor);
  const range = objectValue(anchor.range ?? metadata.range ?? comment.range);
  const candidates = [
    comment.line,
    comment.line_number,
    metadata.line,
    metadata.lineNumber,
    metadata.line_number,
    anchor.line,
    anchor.lineNumber,
    anchor.line_number,
    range.startLine,
    range.start_line
  ];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (Number.isInteger(value) && value > 0)
      return value;
  }
  return null;
}
function formatDownloadedComment(comment) {
  const id = stringValue(comment.id) ?? "";
  const author = stringValue(comment.created_by_actor_npub) ?? stringValue(comment.sender_npub) ?? stringValue(comment.updated_by_actor_npub) ?? "";
  const createdAt = stringValue(comment.created_at) ?? "";
  const body = (stringValue(comment.body) ?? "").replace(/<\/comment>/gi, "<\\/comment>");
  const attrs = [
    id ? `id="${escapeXmlAttr(id)}"` : "",
    author ? `author="${escapeXmlAttr(author)}"` : "",
    createdAt ? `created_at="${escapeXmlAttr(createdAt)}"` : ""
  ].filter(Boolean).join(" ");
  return `<comment${attrs ? ` ${attrs}` : ""}>
${body}
</comment>`;
}
function extensionForContentType(contentType) {
  const normalized = contentType.toLowerCase().split(";")[0]?.trim() ?? "";
  const fromType = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/svg+xml": ".svg",
    "audio/mpeg": ".mp3",
    "audio/mp4": ".m4a",
    "audio/wav": ".wav",
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/markdown": ".md"
  };
  return fromType[normalized] ?? "";
}
function escapeXmlAttr(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function objectValue(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function stringValue(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
async function readJsonResponse(response, label) {
  const text = await response.text();
  let payload = {};
  if (text.trim()) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: text };
    }
  }
  if (!response.ok) {
    const error = payload && typeof payload === "object" && typeof payload.error === "string" ? payload.error : response.statusText;
    throw new FlightDeckPgResponseError(response.status, { ...payload, error }, label);
  }
  return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : { value: payload };
}
function normalizeEmoji(emoji) {
  const map = {
    "+1": "thumbs_up",
    ":thumbs_up:": "thumbs_up",
    thumbs_up: "thumbs_up",
    smile: "smile",
    heart: "heart",
    eyes: "eyes",
    party: "party",
    white_check_mark: "white_check_mark"
  };
  return map[emoji] ?? emoji;
}
var MissingFlightDeckPgRouteError;
var init_client = __esm(() => {
  init_attachment_download();
  init_record_commands();
  init_mentions();
  init_document_update_base();
  init_context_tree();
  init_document_edit_lease();
  init_response_error();
  init_thread_history();
  init_esm();
  init_tower_client();
  init_capability_client();
  init_tower_transport_runtime();
  init_remote_tower_transport();
  MissingFlightDeckPgRouteError = class MissingFlightDeckPgRouteError extends Error {
    routeGap;
    constructor(routeGap) {
      super(`Missing Flight Deck PG route: ${String(routeGap.method)} ${String(routeGap.path)}`);
      this.routeGap = routeGap;
    }
  };
});

// src/flightdeck-pg/cli.ts
import { readFileSync as readFileSync2 } from "fs";
import { basename as basename2 } from "path";
async function runFlightDeckPgCli(argv, io = {}) {
  try {
    const parsed = parseFlightDeckOptions(argv);
    if (!parsed.positionals.length || parsed.positionals[0] === "help" || parsed.flags.has("--help") || parsed.positionals[0] === "context-tree" && parsed.positionals[1] === "help") {
      const stdout = parsed.positionals[0] === "context-tree" ? contextCliHelp : usageText();
      io.stdout?.(stdout);
      return { exitCode: 0, stdout };
    }
    const flags = parsed.flags;
    if (flags.has("--mentions-json") || typeof flags.get("--body") === "string" && String(flags.get("--body")).match(/mention:(agent|person):/)) {
      const message = withCliMentions(requiredFlag(flags, "--body", "body"), mentionsFlag(flags).mentions);
      flags.set("--body", message.body);
    }
    const keyInput = stringFlag(flags, "--key") ?? undefined;
    const sessionId = stringFlag(flags, "--session-id") ?? Bun.env.SESSION_ID ?? null;
    const wingmanUrl = stringFlag(flags, "--url") ?? Bun.env.WINGMAN_URL ?? null;
    const hasBrokerContext = Boolean(sessionId && Bun.env.WINGMAN_CAPABILITY?.trim());
    const useBotCrypto = flags.has("--bot-crypto") || !keyInput && hasBrokerContext;
    if (useBotCrypto && keyInput)
      throw new Error("--bot-crypto cannot be combined with --key.");
    const explicitTowerUrl = stringFlag(flags, "--tower-url");
    const explicitAppNpub = stringFlag(flags, "--app-npub");
    let towerUrl = explicitTowerUrl ?? Bun.env.TOWER_URL ?? Bun.env.FLIGHTDECK_TOWER_URL ?? null;
    let appNpub = explicitAppNpub ?? Bun.env.FLIGHTDECK_APP_NPUB ?? null;
    let initialContext = null;
    if (sessionId && useBotCrypto) {
      initialContext = await fetchFlightDeckDispatchContext({
        wingmanUrl,
        sessionId,
        fetchImpl: io.fetchImpl
      });
      const workspace = objectValue2(initialContext.workspace);
      towerUrl = explicitTowerUrl ?? stringValue2(workspace.backendBaseUrl) ?? towerUrl;
      appNpub = explicitAppNpub ?? stringValue2(workspace.sourceAppNpub) ?? appNpub;
    }
    if (parsed.positionals[0] === "context" && initialContext && (!towerUrl || !appNpub)) {
      const output = formatOutput(initialContext, flags.has("--json"));
      io.stdout?.(output);
      return { exitCode: 0, stdout: output };
    }
    if (initialContext?.transportProfile === "fresh_app") {
      if (explicitTowerUrl || explicitAppNpub)
        throw new Error("Fresh sessions require their exact approved binding; backend/app overrides are unavailable");
      const result = await runFreshAppCli(parsed.positionals, (name) => name === "--unassign" && flags.has(name) ? "true" : stringFlag(flags, name) ?? undefined, readTextFile, (action, body) => callCapabilityBroker("/api/mcp/wingman/flightdeck", { action, ...body }, {
        wingmanUrl: Bun.env.WINGMAN_BROKER_URL?.trim() || wingmanUrl || "",
        sessionId,
        capabilityToken: Bun.env.WINGMAN_CAPABILITY?.trim() ?? "",
        fetch: io.fetchImpl
      }), initialContext);
      const output = formatOutput(result, flags.has("--json"));
      io.stdout?.(output);
      return { exitCode: 0, stdout: output };
    }
    const client = new FlightDeckPgClient(resolveFlightDeckPgConfig({
      towerUrl,
      wingmanUrl,
      appNpub,
      secretKey: useBotCrypto ? null : resolveSecretKey(keyInput),
      botCrypto: useBotCrypto,
      sessionId,
      initialContext,
      fetchImpl: io.fetchImpl
    }));
    const defaults = await resolveCommandDefaults(client, parsed.positionals, flags);
    const inboxSession = objectValue2(initialContext?.agentInbox).mode === "inbox_required";
    const helperWrite = inboxSession && sessionId ? await dispatchInboxSessionWrite(parsed.positionals, flags, defaults, {
      sessionId,
      wingmanUrl,
      fetchImpl: io.fetchImpl,
      workspaceId: stringValue2(objectValue2(initialContext?.workspace).workspaceId) ?? null
    }) : undefined;
    const result = helperWrite ?? await dispatch(client, parsed.positionals, flags, defaults);
    const text = formatOutput(result, flags.has("--json"));
    io.stdout?.(text);
    return { exitCode: 0, stdout: text };
  } catch (error) {
    const payload = serializeError(error);
    const text = JSON.stringify(payload, null, 2);
    io.stderr?.(text);
    return { exitCode: 1, stderr: text };
  }
}
async function fetchFlightDeckDispatchContext(input) {
  const targetWingmanUrl = input.wingmanUrl?.trim().replace(/\/$/, "") ?? "";
  const brokerUrl = Bun.env.WINGMAN_BROKER_URL?.trim().replace(/\/$/, "") || targetWingmanUrl;
  if (!brokerUrl) {
    throw new Error("Missing Wingman URL for Flight Deck PG dispatch context. Pass --url or set WINGMAN_URL.");
  }
  try {
    return await callCapabilityBroker("/api/mcp/wingman/flightdeck", { action: "context" }, {
      wingmanUrl: brokerUrl,
      sessionId: input.sessionId,
      capabilityToken: Bun.env.WINGMAN_CAPABILITY?.trim() ?? "",
      fetch: input.fetchImpl
    });
  } catch (error) {
    throw new Error(`Autopilot Flight Deck context helper failed: ${error.message}`);
  }
}
async function dispatchInboxSessionWrite(args, flags, defaults, broker) {
  const [area, action, id] = args;
  const command = `${area ?? ""} ${action ?? ""}`.trim();
  const workspaceFlag = stringFlag(flags, "--workspace");
  if (workspaceFlag && workspaceFlag !== broker.workspaceId)
    return;
  const helper = async (helperAction, params) => {
    const brokerUrl = Bun.env.WINGMAN_BROKER_URL?.trim().replace(/\/$/, "") || broker.wingmanUrl?.trim().replace(/\/$/, "") || "";
    return callCapabilityBroker("/api/mcp/wingman/flightdeck", { action: helperAction, ...params }, {
      wingmanUrl: brokerUrl,
      sessionId: broker.sessionId,
      capabilityToken: Bun.env.WINGMAN_CAPABILITY?.trim() ?? "",
      fetch: broker.fetchImpl
    });
  };
  const threadId = id ?? defaults.threadId ?? null;
  const taskId = id ?? defaults.taskId ?? null;
  if (command === "chat create" || command === "thread create") {
    return helper("chat_reply", {
      channelId: stringFlag(flags, "--channel") ?? defaults.channelId ?? null,
      createThread: true,
      body: requiredFlag(flags, "--body", "body"),
      ...mentionsFlag(flags)
    });
  }
  if (command === "chat reply") {
    return helper("chat_reply", {
      channelId: stringFlag(flags, "--channel") ?? defaults.channelId ?? null,
      threadId: stringFlag(flags, "--thread") ?? defaults.threadId ?? null,
      body: requiredFlag(flags, "--body", "body"),
      ...mentionsFlag(flags)
    });
  }
  if (command === "task comment") {
    return helper("task_comment", { taskId, body: requiredFlag(flags, "--body", "body"), threadId: stringFlag(flags, "--thread") ?? null, ...mentionsFlag(flags) });
  }
  if (command === "doc reply")
    return helper("doc_reply", { documentId: requiredArg(id, "doc id"), body: requiredFlag(flags, "--body", "body"), commentId: stringFlag(flags, "--comment") ?? null, ...mentionsFlag(flags) });
  if (command === "doc create") {
    return helper("doc_create", {
      channelId: stringFlag(flags, "--channel") ?? defaults.channelId ?? null,
      title: requiredFlag(flags, "--title", "title"),
      body: readTextFile(requiredFlag(flags, "--body-file", "body file"))
    });
  }
  if (command === "task create") {
    return helper("task_create", {
      channelId: stringFlag(flags, "--channel") ?? defaults.channelId ?? null,
      title: requiredFlag(flags, "--title", "title"),
      description: stringFlag(flags, "--body") ?? stringFlag(flags, "--description") ?? null,
      state: stringFlag(flags, "--state") ?? null,
      priority: stringFlag(flags, "--priority") ?? null,
      threadId: stringFlag(flags, "--thread") ?? null
    });
  }
  if (command === "file upload") {
    const path = requiredFlag(flags, "--path", "path");
    const file = Bun.file(path);
    if (file.size > SESSION_FILE_UPLOAD_MAX_BYTES)
      throw new Error(`File exceeds the ${SESSION_FILE_UPLOAD_MAX_BYTES} byte session upload limit.`);
    return helper("file_upload", {
      channelId: stringFlag(flags, "--channel") ?? defaults.channelId ?? null,
      fileName: basename2(path),
      contentType: stringFlag(flags, "--content-type") ?? (file.type || "application/octet-stream"),
      base64_data: Buffer.from(await file.arrayBuffer()).toString("base64")
    });
  }
  if (command === "task state")
    return helper("task_state", { taskId, state: requiredFlag(flags, "--state", "state") });
  if (command === "doc update") {
    const hasBase = flags.get("--base-row-version") || flags.get("--base-version-id") || flags.get("--base-body-sha256-hex");
    return helper("doc_update", {
      documentId: id,
      body: readTextFile(requiredFlag(flags, "--body-file", "body file")),
      ...hasBase ? { captured_base: { row_version: Number(flags.get("--base-row-version")), base_version_id: String(flags.get("--base-version-id") ?? ""), base_body_sha256_hex: String(flags.get("--base-body-sha256-hex") ?? "") } } : {}
    });
  }
  return;
}
function mentionsFlag(flags) {
  return { mentions: parseCliMentions(stringFlag(flags, "--mentions-json")) };
}
async function dispatch(client, args, flags, defaults) {
  const [area, action, id] = args;
  if (!area || area === "help")
    return usageText();
  const limit = optionalNumber(flags, "--limit");
  if (area === "context-tree")
    return runContextCli(client.contextTree, args, flags);
  if (area === "context")
    return await client.context();
  if (area === "status")
    return await client.status();
  if (area === "workspaces" && action === "list")
    return await client.listWorkspaces();
  if (area === "workspace" && action === "show")
    return await client.showWorkspace(requiredArg(id, "workspace id"));
  if (area === "workspace" && action === "me")
    return await client.workspaceMe(requiredArg(id, "workspace id"));
  const workspaceId = requiredValue(flags, defaults, "--workspace", "workspace id");
  if (area === "message" && action === "show")
    return client.showMessage(workspaceId, requiredArg(id, "message id"));
  if (area === "scopes" && action === "list")
    return await client.listScopes(workspaceId);
  if (area === "scope" && action === "show")
    return await client.showScope(workspaceId, requiredArg(id ?? defaults.scopeId, "scope id"));
  if (area === "channels" && action === "list")
    return await client.listChannels(workspaceId, requiredValue(flags, defaults, "--scope", "scope id"), limit);
  if (area === "channel" && action === "show")
    return await client.showChannel(workspaceId, requiredArg(id ?? defaults.channelId, "channel id"));
  if (area === "threads" && action === "list")
    return await client.listThreads(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), limit, stringFlag(flags, "--cursor"));
  if (area === "thread" && action === "read")
    return await client.readThread(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), requiredArg(id ?? defaults.threadId, "thread id"), limit);
  if (area === "chat" && action === "reply")
    return await client.reply(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), requiredValue(flags, defaults, "--thread", "thread id"), requiredFlag(flags, "--body", "body"), mentionsFlag(flags).mentions);
  if ((area === "chat" || area === "thread") && action === "create")
    return client.reply(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), null, requiredFlag(flags, "--body", "body"), mentionsFlag(flags).mentions, true);
  if (area === "thread" && action === "rename")
    return client.renameThread(workspaceId, requiredArg(id, "thread id"), requiredFlag(flags, "--title", "title"));
  if (area === "tasks" && action === "list")
    return await client.listTasks(workspaceId, {
      channelId: valueFromFlagOrDefault(flags, defaults, "--channel"),
      scopeId: valueFromFlagOrDefault(flags, defaults, "--scope"),
      cursor: stringFlag(flags, "--cursor"),
      limit
    });
  if (area === "task" && action === "show")
    return await client.showTask(workspaceId, requiredArg(id ?? defaults.taskId, "task id"));
  if (area === "task" && action === "create")
    return await client.createTask(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), {
      title: requiredFlag(flags, "--title", "title"),
      description: stringFlag(flags, "--body") ?? stringFlag(flags, "--description"),
      state: stringFlag(flags, "--state") ?? undefined,
      priority: stringFlag(flags, "--priority") ?? undefined,
      threadId: valueFromFlagOrDefault(flags, defaults, "--thread")
    });
  if (area === "task" && action === "patch")
    return await client.patchTask(workspaceId, requiredArg(id ?? defaults.taskId, "task id"), readJsonFile(requiredFlag(flags, "--json-file", "json file")));
  if (area === "task" && action === "move")
    return await client.moveTask(workspaceId, requiredArg(id ?? defaults.taskId, "task id"), requiredFlag(flags, "--destination-channel", "destination channel id"), stringFlag(flags, "--destination-scope"));
  if (area === "task" && action === "state")
    return await client.updateTaskState(workspaceId, requiredArg(id ?? defaults.taskId, "task id"), requiredFlag(flags, "--state", "state"));
  if (area === "task" && action === "comments")
    return await client.listTaskComments(workspaceId, requiredArg(id ?? defaults.taskId, "task id"), limit, stringFlag(flags, "--cursor"), flags.has("--all"));
  if (area === "task" && action === "comment")
    return await client.commentTask(workspaceId, requiredArg(id ?? defaults.taskId, "task id"), requiredFlag(flags, "--body", "body"), valueFromFlagOrDefault(flags, defaults, "--thread"), mentionsFlag(flags).mentions);
  if (area === "task" && action === "assign")
    return await client.assignTask(workspaceId, requiredArg(id ?? defaults.taskId, "task id"), requiredFlag(flags, "--agent", "agent actor id"));
  if (area === "docs" && action === "list")
    return await client.listDocs(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), limit, stringFlag(flags, "--cursor"));
  if (area === "doc" && action === "create")
    return await client.createDoc(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), requiredFlag(flags, "--title", "title"), readTextFile(requiredFlag(flags, "--body-file", "body file")));
  if (area === "doc" && action === "show")
    return await client.showDoc(workspaceId, requiredArg(id, "doc id"), flags.has("--body"));
  if (area === "doc" && action === "download")
    return await client.downloadDoc(workspaceId, requiredArg(id, "doc ref"), requiredFlag(flags, "--out", "output path"), {
      includeComments: !flags.has("--no-comments"),
      downloadStorage: !flags.has("--no-storage")
    });
  if (area === "doc-download")
    return await client.downloadDoc(workspaceId, requiredArg(action, "doc ref"), requiredArg(id ?? stringFlag(flags, "--out") ?? undefined, "output path"), {
      includeComments: !flags.has("--no-comments"),
      downloadStorage: !flags.has("--no-storage")
    });
  if (area === "doc" && action === "update")
    return await client.updateDoc(workspaceId, requiredArg(id, "doc id"), readTextFile(requiredFlag(flags, "--body-file", "body file")), flags.get("--base-row-version") || flags.get("--base-version-id") || flags.get("--base-body-sha256-hex") ? {
      row_version: Number(flags.get("--base-row-version")),
      base_version_id: String(flags.get("--base-version-id") ?? ""),
      base_body_sha256_hex: String(flags.get("--base-body-sha256-hex") ?? "")
    } : undefined);
  if (area === "doc" && action === "move")
    return await client.moveDoc(workspaceId, requiredArg(id, "doc id"), requiredFlag(flags, "--destination-channel", "destination channel id"), stringFlag(flags, "--destination-scope"));
  if (area === "doc" && action === "comments")
    return await client.listDocComments(workspaceId, requiredArg(id, "doc id"), limit, stringFlag(flags, "--cursor"), flags.has("--all"));
  if (area === "doc" && action === "reply")
    return await client.replyDoc(workspaceId, requiredArg(id, "doc id"), requiredFlag(flags, "--body", "body"), stringFlag(flags, "--comment"), mentionsFlag(flags).mentions);
  if (area === "files" && action === "list")
    return await client.listFiles(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), limit, stringFlag(flags, "--cursor"));
  if (area === "file" && action === "upload")
    return await client.uploadFile(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), requiredFlag(flags, "--path", "path"), stringFlag(flags, "--content-type"));
  if (area === "attachment" && action === "download")
    return client.downloadAttachment(workspaceId, requiredFlag(flags, "--message", "source message id"), requiredArg(id, "storage object id"), requiredFlag(flags, "--out", "output path"));
  if (area === "attachment" && ["blossom", "publish", "unpublish"].includes(action || "")) {
    if (action === "publish" && !flags.has("--public"))
      throw new Error("--public is required to acknowledge anonymous downloading and copying.");
    return await client.attachmentBlossom(workspaceId, requiredFlag(flags, "--message", "source message id"), requiredArg(id, "storage object id"), action === "blossom" ? "status" : action);
  }
  if (area === "file" && ["blossom", "publish", "unpublish"].includes(action || "")) {
    if (action === "publish" && !flags.has("--public"))
      throw new Error("Publishing makes these bytes anonymously public. Pass --public to confirm this consequence.");
    return await client.fileBlossom(workspaceId, requiredArg(id, "file id"), action === "blossom" ? "status" : action, action === "blossom" ? undefined : requiredFlag(flags, "--version", "selected file version id"));
  }
  if (area === "file" && action === "download")
    return client.downloadFile(workspaceId, requiredArg(id, "file id"), requiredFlag(flags, "--out", "output path"));
  if (area === "file" && action === "show")
    return await client.showFile(workspaceId, requiredArg(id, "file id"), flags.has("--object"));
  if (area === "audio" && action === "create")
    return await client.createAudio(workspaceId, requiredValue(flags, defaults, "--channel", "channel id"), requiredFlag(flags, "--file", "file"), stringFlag(flags, "--content-type"));
  if (area === "reactions" && action === "create")
    return await client.createReaction(workspaceId, requiredFlag(flags, "--target", "target"), requiredFlag(flags, "--emoji", "emoji"));
  if (area === "events" && action === "poll")
    return await client.pollEvents(workspaceId, stringFlag(flags, "--since"), limit);
  if (area === "members" && action === "list")
    return await client.listMembers(workspaceId);
  if (area === "workrooms" && action === "list")
    return await client.listWorkrooms(workspaceId, {
      scopeId: valueFromFlagOrDefault(flags, defaults, "--scope"),
      channelId: valueFromFlagOrDefault(flags, defaults, "--channel"),
      status: stringFlag(flags, "--status"),
      limit
    });
  if (area === "workrooms" && action === "search")
    return await client.searchWorkrooms(workspaceId, {
      query: requiredFlag(flags, "--query", "query"),
      scopeId: valueFromFlagOrDefault(flags, defaults, "--scope"),
      channelId: valueFromFlagOrDefault(flags, defaults, "--channel"),
      limit
    });
  if (area === "workroom" && action === "show")
    return await client.showWorkroom(workspaceId, requiredArg(id, "workroom id"), limit);
  if (area === "workroom" && action === "events")
    return await client.listWorkroomEvents(workspaceId, requiredArg(id, "workroom id"), limit);
  if (area === "workroom" && action === "event")
    return await client.appendWorkroomEvent(workspaceId, requiredArg(id, "workroom id"), {
      eventType: requiredFlag(flags, "--type", "event type"),
      title: stringFlag(flags, "--title"),
      body: stringFlag(flags, "--body"),
      targetType: stringFlag(flags, "--target-type"),
      targetRef: stringFlag(flags, "--target-ref"),
      visibility: stringFlag(flags, "--visibility"),
      payload: readOptionalJsonFile(flags, "--payload-file")
    });
  if (area === "workroom" && action === "links")
    return await client.listWorkroomLinks(workspaceId, requiredArg(id, "workroom id"), limit);
  if (area === "workroom" && action === "link")
    return await client.appendWorkroomLink(workspaceId, requiredArg(id, "workroom id"), {
      linkType: requiredFlag(flags, "--link-type", "link type"),
      targetType: requiredFlag(flags, "--target-type", "target type"),
      targetId: stringFlag(flags, "--target-id"),
      externalUrl: stringFlag(flags, "--external-url"),
      label: stringFlag(flags, "--label"),
      status: stringFlag(flags, "--status"),
      metadata: readOptionalJsonFile(flags, "--metadata-file")
    });
  if (area === "workroom" && action === "approval-request")
    return await client.requestProductionMergeApproval(workspaceId, requiredArg(id, "workroom id"), {
      repo: stringFlag(flags, "--repo"),
      fromBranch: stringFlag(flags, "--from-branch"),
      toBranch: requiredFlag(flags, "--to-branch", "production branch"),
      commit: requiredFlag(flags, "--commit", "commit"),
      previewUrl: stringFlag(flags, "--preview-url"),
      validationEvidence: commaListFlag(flags, "--validation"),
      title: stringFlag(flags, "--title"),
      summary: stringFlag(flags, "--summary"),
      reviewerNpub: stringFlag(flags, "--reviewer-npub"),
      metadata: readOptionalJsonFile(flags, "--metadata-file")
    });
  if (area === "workroom" && action === "production-merge-check")
    return await client.checkProductionMergeApproval(workspaceId, requiredArg(id, "workroom id"), {
      repo: stringFlag(flags, "--repo"),
      toBranch: requiredFlag(flags, "--to-branch", "production branch"),
      commit: requiredFlag(flags, "--commit", "commit")
    });
  if (area === "approvals" && action === "list")
    return await client.listApprovals(workspaceId, {
      targetType: stringFlag(flags, "--target-type"),
      targetId: stringFlag(flags, "--target-id"),
      action: stringFlag(flags, "--action"),
      status: stringFlag(flags, "--status"),
      limit
    });
  if (area === "approval" && action === "show")
    return await client.showApproval(workspaceId, requiredArg(id, "approval id"));
  throw new Error(`Unknown flightdeck command: ${[area, action, id].filter(Boolean).join(" ")}`);
}
async function resolveCommandDefaults(client, args, flags) {
  if (!commandUsesDispatchContext(args) || hasAllRequiredDispatchFlags(args, flags))
    return {};
  const context = await client.context();
  const defaults = parseDispatchDefaults(context);
  const explicitWorkspace = stringFlag(flags, "--workspace");
  if (explicitWorkspace && explicitWorkspace !== defaults.workspaceId) {
    return {};
  }
  return defaults;
}
function commandUsesDispatchContext(args) {
  const [area, action] = args;
  if (area === "doc-download")
    return true;
  return [
    "scopes:list",
    "scope:show",
    "channels:list",
    "channel:show",
    "message:show",
    "threads:list",
    "thread:read",
    "chat:reply",
    "chat:create",
    "thread:create",
    "thread:rename",
    "file:download",
    "tasks:list",
    "task:show",
    "task:create",
    "task:patch",
    "task:move",
    "task:state",
    "task:comments",
    "task:comment",
    "task:assign",
    "docs:list",
    "doc:create",
    "doc:show",
    "doc:download",
    "doc:update",
    "doc:move",
    "doc:comments",
    "doc:reply",
    "files:list",
    "file:upload",
    "file:show",
    "attachment:download",
    "attachment:blossom",
    "attachment:publish",
    "attachment:unpublish",
    "file:blossom",
    "file:publish",
    "file:unpublish",
    "audio:create",
    "reactions:create",
    "events:poll",
    "members:list",
    "workrooms:list",
    "workrooms:search",
    "workroom:show",
    "workroom:events",
    "workroom:event",
    "workroom:links",
    "workroom:link",
    "workroom:approval-request",
    "workroom:production-merge-check",
    "approvals:list",
    "approval:show"
  ].includes(`${area}:${action}`);
}
function hasAllRequiredDispatchFlags(args, flags) {
  const [area, action, id] = args;
  if (!stringFlag(flags, "--workspace"))
    return false;
  if (["channels:list"].includes(`${area}:${action}`))
    return Boolean(stringFlag(flags, "--scope"));
  if (["threads:list", "docs:list", "files:list"].includes(`${area}:${action}`))
    return Boolean(stringFlag(flags, "--channel"));
  if (["thread:read"].includes(`${area}:${action}`))
    return Boolean(stringFlag(flags, "--channel") && id);
  if (["chat:reply"].includes(`${area}:${action}`))
    return Boolean(stringFlag(flags, "--channel") && stringFlag(flags, "--thread"));
  if (["task:show", "task:patch", "task:move", "task:state", "task:comments", "task:comment", "task:assign"].includes(`${area}:${action}`))
    return Boolean(id);
  if (["doc:download"].includes(`${area}:${action}`))
    return Boolean(id);
  if (area === "doc-download")
    return Boolean(action);
  if (["task:create", "doc:create", "file:upload", "audio:create", "chat:create", "thread:create"].includes(`${area}:${action}`))
    return Boolean(stringFlag(flags, "--channel"));
  if (["workroom:show", "workroom:events", "workroom:event", "workroom:links", "workroom:link", "workroom:approval-request", "workroom:production-merge-check", "approval:show"].includes(`${area}:${action}`))
    return Boolean(id);
  return true;
}
function parseDispatchDefaults(context) {
  const workspace = objectValue2(context.workspace);
  const chat = objectValue2(context.chat);
  const routing = objectValue2(context.routing);
  const record = objectValue2(context.record);
  const bindingType = stringValue2(routing.bindingType);
  const bindingId = stringValue2(routing.bindingId);
  const recordFamily = stringValue2(record.recordFamily);
  const recordId = stringValue2(record.recordId);
  return {
    workspaceId: stringValue2(workspace.workspaceId),
    channelId: stringValue2(chat.channelId) ?? stringValue2(routing.channelId),
    threadId: stringValue2(chat.threadId) ?? stringValue2(routing.threadId),
    scopeId: stringValue2(routing.scopeId) ?? stringValue2(workspace.scopeId),
    taskId: bindingType === "task" ? bindingId : recordFamily === "task" ? recordId : undefined
  };
}
function stringFlag(flags, name) {
  const value = flags.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function requiredValue(flags, defaults, name, label) {
  const value = valueFromFlagOrDefault(flags, defaults, name);
  if (!value)
    throw new Error(`Missing required ${label}. Pass ${name} or run from a SESSION_ID with Flight Deck dispatch context.`);
  return value;
}
function requiredFlag(flags, name, label) {
  const value = stringFlag(flags, name);
  if (!value)
    throw new Error(`Missing required ${label}. Pass ${name}.`);
  return value;
}
function valueFromFlagOrDefault(flags, defaults, name) {
  return stringFlag(flags, name) ?? defaultForFlag(defaults, name) ?? null;
}
function defaultForFlag(defaults, name) {
  if (name === "--workspace")
    return defaults.workspaceId;
  if (name === "--channel")
    return defaults.channelId;
  if (name === "--thread")
    return defaults.threadId;
  if (name === "--task")
    return defaults.taskId;
  if (name === "--scope")
    return defaults.scopeId;
  return;
}
function requiredArg(value, label) {
  if (!value)
    throw new Error(`Missing required ${label}.`);
  return value;
}
function optionalNumber(flags, name) {
  const value = stringFlag(flags, name);
  if (!value)
    return;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1)
    throw new Error(`${name} must be a positive integer.`);
  return parsed;
}
function readJsonFile(path) {
  const parsed = JSON.parse(readTextFile(path));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new Error(`${path} must contain a JSON object.`);
  return parsed;
}
function readOptionalJsonFile(flags, name) {
  const path = stringFlag(flags, name);
  return path ? readJsonFile(path) : null;
}
function commaListFlag(flags, name) {
  const value = stringFlag(flags, name);
  if (!value)
    return [];
  return value.split(",").map((entry) => entry.trim()).filter(Boolean);
}
function readTextFile(path) {
  return readFileSync2(path, "utf8");
}
function formatOutput(result, json) {
  if (json || typeof result !== "string")
    return JSON.stringify(result, null, 2);
  return result;
}
function objectValue2(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function stringValue2(value) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}
function serializeError(error) {
  if (error instanceof FlightDeckPgResponseError)
    return { ok: false, ...error.envelope, status: error.status };
  if (error instanceof Error && "envelope" in error && "status" in error)
    return { ok: false, ...error.envelope, status: error.status };
  if (error instanceof MissingFlightDeckPgRouteError) {
    return { ok: false, error: error.message, missingRoute: error.routeGap };
  }
  return { ok: false, error: error instanceof Error ? error.message : String(error) };
}
var init_cli = __esm(() => {
  init_cli_help();
  init_mentions();
  init_cli_options2();
  init_context_cli();
  init_response_error();
  init_auth();
  init_capability_client();
  init_flightdeck_file_upload();
  init_client();
});

// clis/session-queue.ts
init_auth();
async function runSessionQueueCli(argv, deps = {}) {
  const positional = [];
  const flags = new Map;
  for (let index = 0;index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    if (arg === "--json" || arg === "--bot-crypto")
      continue;
    if (!["--session", "--revision", "--reason", "--url", "--claim-token", "--resolution"].includes(arg))
      throw new Error(`Unknown queue option: ${arg}`);
    const value = argv[++index];
    if (!value || value.startsWith("--"))
      throw new Error(`${arg} requires a value`);
    flags.set(arg, value);
  }
  const env = deps.env ?? Bun.env;
  const sessionId = flags.get("--session") ?? env.SESSION_ID;
  if (!sessionId?.trim())
    throw new Error("SESSION_ID or --session is required");
  const action = positional[0];
  const base = flags.get("--url") ?? env.WINGMAN_URL ?? "http://127.0.0.1:3600";
  const path = `/api/sessions/${encodeURIComponent(sessionId)}/queue`;
  const request = deps.request ?? requestJsonBotCrypto;
  let payload;
  if (action === "list" && positional.length === 1) {
    payload = await request(base, "GET", path);
  } else if (["acknowledge", "consume", "reconcile"].includes(action) && positional.length === 2) {
    const revision = flags.get("--revision");
    const reason = flags.get("--reason");
    if (!revision || !/^[1-9][0-9]*$/.test(revision) || !reason?.trim()) {
      throw new Error("acknowledge requires <item-id> --revision <read revision> --reason <text>");
    }
    const body = { revision, reason };
    if (action === "reconcile") {
      const token = flags.get("--claim-token");
      const resolution = flags.get("--resolution");
      if (!token || !["accepted", "retry"].includes(resolution ?? ""))
        throw new Error("reconcile requires --claim-token and --resolution accepted|retry; retry may duplicate accepted work");
      body.claimToken = token;
      body.resolution = resolution;
    }
    payload = await request(base, "POST", `${path}/${encodeURIComponent(positional[1])}/${action}`, body);
  } else {
    throw new Error("Usage: wingman session queue list | consume | acknowledge <item-id> --revision <revision> --reason <text> [--session <id>]");
  }
  (deps.stdout ?? console.log)(JSON.stringify(payload, null, 2));
  return 0;
}

// clis/wingman.ts
init_cli();

// src/forgejo/cli.ts
import { readFileSync as readFileSync3 } from "fs";

// src/forgejo/issues-client.ts
init_capability_client();

// src/git/native-forgejo-login.ts
function trustedOrigin(value) {
  const url = new URL(value);
  if (url.username || url.password || url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) {
    throw new Error("Forgejo authentication requires HTTPS (HTTP is allowed only on loopback).");
  }
  return url.origin;
}

// src/forgejo/issues-client.ts
class NativeForgejoIssueError extends Error {
  status;
  code = "forgejo_request_failed";
  constructor(status) {
    super(`Native Forgejo request failed (${status}).`);
    this.status = status;
  }
}

class NativeForgejoIssuesClient {
  config;
  origin;
  fetchImpl;
  constructor(config) {
    this.config = config;
    this.origin = trustedOrigin(config.forgejoUrl);
    if (this.origin !== config.forgejoUrl.replace(/\/$/, ""))
      throw new Error("Forgejo URL must be an origin.");
    this.fetchImpl = config.fetchImpl ?? config.capabilityContext.fetch ?? fetch;
  }
  async listIssues(repository, input) {
    return this.request(repository, "GET", `/issues?${new URLSearchParams(Object.entries(input).map(([k, v]) => [k, String(v)]))}`);
  }
  async readIssue(repository, number) {
    return this.request(repository, "GET", `/issues/${number}`);
  }
  async createIssue(repository, input) {
    return this.request(repository, "POST", "/issues", input);
  }
  async commentIssue(repository, number, input) {
    return this.request(repository, "POST", `/issues/${number}/comments`, input);
  }
  async listPulls(repository) {
    return this.request(repository, "GET", "/pulls");
  }
  async readPull(repository, number) {
    return this.request(repository, "GET", `/pulls/${number}`);
  }
  async createPull(repository, input) {
    return this.request(repository, "POST", "/pulls", input);
  }
  async request(repository, method, suffix, body) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(repository))
      throw new Error("--repo must be native owner/repository.");
    const parsed = new URL(this.origin);
    for (let attempt = 0;attempt < 2; attempt++) {
      const credential = await callCapabilityBroker("/api/mcp/capabilities/git-credential", {
        protocol: parsed.protocol.slice(0, -1),
        host: parsed.host,
        path: `${repository}.git`
      }, this.config.capabilityContext);
      const response = await this.fetchImpl(`${this.origin}/api/v1/repos/${repository}${suffix}`, {
        method,
        redirect: "error",
        headers: { authorization: `Bearer ${credential.password}`, ...body === undefined ? {} : { "content-type": "application/json" } },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      if (response.ok)
        return response.json();
      if (response.status === 401 && attempt === 0)
        continue;
      throw new NativeForgejoIssueError(response.status);
    }
  }
}

// src/forgejo/cli.ts
async function runForgejoCli(argv, io = {}) {
  try {
    const parsed = parseFlags(argv);
    if (parsed.positionals.length === 0 || parsed.positionals[0] === "help" || parsed.flags.has("--help")) {
      const output = usageText2();
      io.stdout?.(output);
      return { exitCode: 0, stdout: output };
    }
    for (const forbidden of ["--key", "--nsec", "--forgejo-token", "--token"]) {
      if (parsed.flags.has(forbidden)) {
        throw new Error(`${forbidden} is not supported. Forgejo issue commands use the agent session capability. Private signing keys and provider tokens are not accepted.`);
      }
    }
    const env = io.env ?? Bun.env;
    const [area, action] = parsed.positionals;
    if (["bootstrap", "username", "repositories"].includes(area ?? ""))
      throw new Error("Tower Forgejo bootstrap is retired. Manage accounts, usernames and repositories in native Forgejo.");
    const forgejoUrl = stringFlag2(parsed.flags, "--forgejo-url") ?? env.FORGEJO_URL?.trim();
    if (!forgejoUrl)
      throw new Error("Missing Forgejo URL. Pass --forgejo-url or set FORGEJO_URL.");
    const capabilityContext = io.capabilityContext ?? resolveCapabilityContext(parsed.flags, env, io.fetchImpl);
    const client = new NativeForgejoIssuesClient({ forgejoUrl, capabilityContext, fetchImpl: io.fetchImpl });
    const result = await dispatch2(client, parsed.positionals, parsed.flags);
    const output = JSON.stringify(result, null, 2);
    io.stdout?.(output);
    return { exitCode: 0, stdout: output };
  } catch (error) {
    const payload = {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    };
    if (error instanceof NativeForgejoIssueError) {
      payload.status = error.status;
      payload.code = error.code;
    }
    const output = JSON.stringify(payload, null, 2);
    io.stderr?.(output);
    return { exitCode: 1, stderr: output };
  }
}
async function dispatch2(client, positionals, flags) {
  const [area, action, id] = positionals;
  if (!["issues", "pulls"].includes(area ?? ""))
    throw new Error(`Unknown forgejo command: ${positionals.join(" ")}`);
  const repositoryId = requiredFlag2(flags, "--repo", "native owner/repository");
  if (area === "pulls") {
    if (action === "list")
      return client.listPulls(repositoryId);
    if (action === "read")
      return client.readPull(repositoryId, positiveInteger(id, "pull request number"));
    if (action === "create")
      return client.createPull(repositoryId, { title: requiredFlag2(flags, "--title", "title"), body: bodyFlag(flags, false), head: requiredFlag2(flags, "--head", "head branch"), base: requiredFlag2(flags, "--base", "base branch") });
    throw new Error("Use pulls list|read|create.");
  }
  if (action === "list") {
    const state = stringFlag2(flags, "--state") ?? "open";
    if (!["open", "closed", "all"].includes(state))
      throw new Error("--state must be open, closed, or all.");
    return await client.listIssues(repositoryId, {
      state,
      page: integerFlag(flags, "--page", 1),
      limit: integerFlag(flags, "--limit", 30, 100)
    });
  }
  if (action === "read") {
    return await client.readIssue(repositoryId, positiveInteger(id, "issue number"));
  }
  if (action === "create") {
    return await client.createIssue(repositoryId, {
      title: requiredFlag2(flags, "--title", "title"),
      body: bodyFlag(flags, false)
    });
  }
  if (action === "comment") {
    return await client.commentIssue(repositoryId, positiveInteger(id, "issue number"), {
      body: bodyFlag(flags, true)
    });
  }
  throw new Error(`Unknown forgejo issues command: ${action ?? ""}`.trim());
}
function resolveCapabilityContext(flags, env, fetchImpl) {
  const wingmanUrl = stringFlag2(flags, "--wingman-url") ?? stringFlag2(flags, "--url") ?? env.WINGMAN_BROKER_URL?.trim() ?? env.WINGMAN_URL?.trim();
  const sessionId = stringFlag2(flags, "--session-id") ?? env.SESSION_ID?.trim();
  const capabilityToken = env.WINGMAN_CAPABILITY?.trim();
  if (!wingmanUrl || !sessionId || !capabilityToken) {
    throw new Error("Forgejo issue commands require WINGMAN_URL, SESSION_ID, and WINGMAN_CAPABILITY from an agent session. Private signing keys are not accepted.");
  }
  return { wingmanUrl: wingmanUrl.replace(/\/+$/, ""), sessionId, capabilityToken, fetch: fetchImpl };
}
function parseFlags(argv) {
  const flags = new Map;
  const positionals = [];
  for (let index = 0;index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const next = argv[index + 1];
    if (!next || next.startsWith("--")) {
      flags.set(arg, true);
      continue;
    }
    flags.set(arg, next);
    index += 1;
  }
  return { positionals, flags };
}
function stringFlag2(flags, name) {
  const value = flags.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
}
function requiredFlag2(flags, name, label) {
  const value = stringFlag2(flags, name);
  if (!value)
    throw new Error(`Missing required ${label}. Pass ${name}.`);
  return value;
}
function integerFlag(flags, name, fallback, maximum = Number.MAX_SAFE_INTEGER) {
  const value = stringFlag2(flags, name);
  if (!value)
    return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}.`);
  }
  return parsed;
}
function positiveInteger(value, label) {
  const parsed = Number(value);
  if (!value || !Number.isSafeInteger(parsed) || parsed < 1)
    throw new Error(`${label} must be a positive integer.`);
  return parsed;
}
function bodyFlag(flags, required) {
  const inline = stringFlag2(flags, "--body");
  const file = stringFlag2(flags, "--body-file");
  if (inline && file)
    throw new Error("Pass only one of --body or --body-file.");
  const body = file ? readFileSync3(file, "utf8") : inline ?? "";
  if (required && !body.trim())
    throw new Error("Missing required comment body. Pass --body or --body-file.");
  return body;
}
function usageText2() {
  return `Wingman native Forgejo client

Usage:
  wingman forgejo issues list --repo owner/repository [--state open|closed|all]
  wingman forgejo issues read <number> --repo owner/repository
  wingman forgejo issues create --repo owner/repository --title <text> [--body <text> | --body-file <path>]
  wingman forgejo issues comment <number> --repo owner/repository (--body <text> | --body-file <path>)
  wingman forgejo pulls list --repo owner/repository
  wingman forgejo pulls read <number> --repo owner/repository
  wingman forgejo pulls create --repo owner/repository --title <text> --head <branch> --base <branch> [--body-file <path>]

Options:
  --forgejo-url <origin> Native Forgejo origin; defaults to FORGEJO_URL
  --wingman-url <url> Autopilot broker; defaults to WINGMAN_BROKER_URL or WINGMAN_URL
  --session-id <id> Agent session; defaults to SESSION_ID

The session broker obtains an account OAuth token through stock Forgejo PKCE
and Tower Nostr sign-in. All issue and pull requests call native Forgejo APIs.
Expired credentials trigger a new sign-in; permission denials are final.`;
}

// clis/dispatch.ts
import { readFile as readFile2 } from "fs/promises";
function parse6(argv) {
  const positional = [];
  const flags = new Map;
  for (let index = 0;index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith("--")) {
      positional.push(value);
      continue;
    }
    const next = argv[index + 1];
    flags.set(value.slice(2), next && !next.startsWith("--") ? argv[++index] : "true");
  }
  return { positional, flags };
}
async function runDispatchCli(argv, env = Bun.env) {
  const { positional, flags } = parse6(argv);
  const action = positional[0] ?? "create";
  const base = (flags.get("url") ?? env.WINGMAN_URL ?? "http://127.0.0.1:3600").replace(/\/$/, "");
  const callerSessionId = env.SESSION_ID;
  const callbackSessionId = flags.get("callback-session") ?? callerSessionId;
  const headers = { "content-type": "application/json" };
  if (callerSessionId)
    headers["x-wingman-session-id"] = callerSessionId;
  let response;
  if (action === "create") {
    const callbackEnabled = flags.get("callback") !== "false";
    if (callbackEnabled && !callbackSessionId)
      throw new Error("SESSION_ID or --callback-session is required; pass --callback false for unmonitored work");
    const prompt = flags.get("prompt") ?? (flags.get("prompt-file") ? await readFile2(flags.get("prompt-file"), "utf8") : "");
    if (!flags.get("agent") || !prompt.trim())
      throw new Error("--agent and --prompt or --prompt-file are required");
    response = await fetch(`${base}/api/session-dispatches`, { method: "POST", headers, body: JSON.stringify({
      agent: flags.get("agent"),
      directory: flags.get("directory"),
      name: flags.get("name"),
      prompt,
      callback: { enabled: callbackEnabled, sessionId: callbackSessionId ?? null }
    }) });
  } else if (action === "list") {
    response = await fetch(`${base}/api/session-dispatches`, { headers });
  } else if (action === "inbox") {
    if (!callerSessionId)
      throw new Error("SESSION_ID is required for the exact-session inbox");
    response = await fetch(`${base}/api/session-dispatches/inbox`, { headers });
  } else {
    const id = positional[1];
    if (!id)
      throw new Error(`dispatch ${action} requires a dispatch ID`);
    const suffix = action === "status" ? "" : `/${action === "retry" ? "retry-callback" : action}`;
    response = await fetch(`${base}/api/session-dispatches/${id}${suffix}`, { method: action === "status" ? "GET" : "POST", headers });
  }
  const body = await response.text();
  if (!response.ok)
    throw new Error(`Dispatch request failed (${response.status}): ${body}`);
  console.log(JSON.stringify(JSON.parse(body), null, 2));
  return 0;
}

// src/topics/cli.ts
init_capability_client();
import { chmodSync as chmodSync3 } from "fs";

// src/topics/config.ts
import { createHash as createHash6 } from "crypto";
import { chmodSync, existsSync, mkdirSync as mkdirSync4, readFileSync as readFileSync4, rmSync, writeFileSync } from "fs";
import { homedir } from "os";
import path from "path";

class TopicsRefusal extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}
function topicsDataDir(env = process.env) {
  const base = env.AMBULANDO_TOPICS_DIR?.trim() || path.join(env.XDG_DATA_HOME?.trim() || path.join(homedir(), ".local", "share"), "ambulando", "topics");
  mkdirSync4(base, { recursive: true, mode: 448 });
  chmodSync(base, 448);
  return base;
}
var configPath = (dir) => path.join(dir, "config.json");
function cohortId(ownerNpub, agentNpub, epoch) {
  return `owner:${ownerNpub}:agent:${agentNpub}:epoch:${epoch}`;
}
function loadTopicsConfig(dir) {
  const file = configPath(dir);
  if (!existsSync(file)) {
    throw new TopicsRefusal("not_configured", "Topic index is not configured. An owner or assigned Chief of Staff runs `ambulando topics init --owner <npub> --agent <npub> --epoch <n> --channel <cohort-channel-id>` in the owner's workspace.");
  }
  const value = JSON.parse(readFileSync4(file, "utf8"));
  if (!value.workspaceId || !value.ownerNpub || !value.agentNpub || !value.channelId || !Number.isSafeInteger(value.assignmentEpoch)) {
    throw new TopicsRefusal("config_invalid", "Topic index configuration is incomplete; re-run `ambulando topics init`.");
  }
  return value;
}
function saveTopicsConfig(dir, config) {
  const file = configPath(dir);
  writeFileSync(file, JSON.stringify(config, null, 2), { mode: 384 });
  chmodSync(file, 384);
}
function storePathFor(dir, input) {
  const key = createHash6("sha256").update(JSON.stringify([input.workspaceId, input.viewerNpub, input.origin.replace(/\/+$/, ""), input.channelId])).digest("hex").slice(0, 24);
  return path.join(dir, `index-${key}.sqlite`);
}
function clearStoreFiles(dbPath) {
  let removed = 0;
  for (const suffix of ["", "-wal", "-shm"]) {
    if (existsSync(dbPath + suffix)) {
      rmSync(dbPath + suffix, { force: true });
      removed++;
    }
  }
  return removed;
}

// src/topics/transport.ts
init_auth();

class TopicsRequestError extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message ?? `${status} ${code}`.trim());
    this.status = status;
    this.code = code;
  }
}
var wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function createBrokerTransport(options) {
  const origin = options.origin.replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const minInterval = options.minIntervalMs ?? 250;
  const sleep = options.sleep ?? wait;
  const sign = options.signer ?? ((url, method, body) => buildBotCryptoAuthHeader(resolveCapabilityBrokerUrl(), url, method, body));
  let next = 0;
  let chain = Promise.resolve();
  const pace = async () => {
    const turn = chain.then(async () => {
      const delay = Math.max(0, next - Date.now());
      if (delay)
        await sleep(delay);
      next = Date.now() + minInterval;
    });
    chain = turn.catch(() => {
      return;
    });
    await turn;
  };
  return {
    async request(method, path, body, headers = {}) {
      for (let attempt = 0;; attempt++) {
        await pace();
        const url = `${origin}${path}`;
        const authorization = await sign(url, method, body);
        const response = await fetchImpl(url, {
          method,
          redirect: "error",
          headers: { authorization, accept: "application/json", ...headers, ...body ? { "content-type": "application/json" } : {} },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(30000)
        });
        const text = await response.text();
        let parsed = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {}
        if (response.ok)
          return parsed ?? {};
        if (response.status === 429 && attempt < 4) {
          await sleep(Math.min(30000, Number(response.headers.get("retry-after") ?? 2) * 1000 || 2000));
          continue;
        }
        const code = String(parsed?.code ?? parsed?.error?.code ?? parsed?.error ?? "");
        throw new TopicsRequestError(response.status, code);
      }
    }
  };
}

// src/topics/access.ts
var root = (workspaceId) => `/api/v4/flightdeck-pg/workspaces/${encodeURIComponent(workspaceId)}`;
async function listAll(transport, pathname, key) {
  const rows = [];
  const seen = new Set;
  let cursor;
  for (let page = 0;page < 50; page++) {
    const body = await transport.request("GET", `${pathname}?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!Array.isArray(body[key]) || body.partial === true || body.complete === false)
      throw new TopicsRefusal("access_unverifiable", `Incomplete ${key} listing.`);
    rows.push(...body[key]);
    cursor = body.next_cursor;
    if (!cursor) {
      if (body.has_more === true)
        throw new TopicsRefusal("access_unverifiable", `Incomplete ${key} listing.`);
      return rows;
    }
    if (seen.has(cursor) || body[key].length === 0)
      throw new TopicsRefusal("access_unverifiable", `Invalid ${key} pagination cursor.`);
    seen.add(cursor);
  }
  throw new TopicsRefusal("access_unverifiable", `Too many ${key} pages.`);
}
var memberNpub = (m) => m.actor?.npub ?? m.npub;
var memberId = (m) => m.actor?.actor_id ?? m.actor?.id ?? m.actor_id ?? m.id;
function checkLocalAccess(config, contextWorkspaceId, viewerNpub) {
  if (!contextWorkspaceId || contextWorkspaceId.toLowerCase() !== config.workspaceId.toLowerCase()) {
    throw new TopicsRefusal("outside_workspace", "The topic index is private to the owner's own workspace; this session is not in it.");
  }
  if (!viewerNpub)
    throw new TopicsRefusal("identity_unknown", "The viewer identity could not be established from the session capability.");
  if (viewerNpub === config.ownerNpub)
    return "owner";
  if (viewerNpub === config.agentNpub)
    return "agent";
  throw new TopicsRefusal("viewer_not_in_cohort", "Only the workspace owner and the assigned Chief of Staff may use the topic index.");
}
async function verifyTopicsAccess(input) {
  const { transport, config, contextWorkspaceId, viewerNpub } = input;
  const role = checkLocalAccess(config, contextWorkspaceId, viewerNpub);
  const base = root(config.workspaceId);
  const channelRes = await transport.request("GET", `${base}/channels/${encodeURIComponent(config.channelId)}`).catch((error) => {
    if (error instanceof TopicsRequestError && [401, 403, 404].includes(error.status))
      throw new TopicsRefusal("access_lost", "The cohort channel is no longer readable by this identity.");
    throw error;
  });
  const channel = channelRes.channel ?? {};
  const meta = channel.metadata?.chief_of_staff ?? {};
  if (channel.id !== config.channelId || channel.workspace_id !== config.workspaceId || channel.deleted_at || channel.archived_at || channel.metadata?.system_key !== "ambulando.chief_of_staff.ontology" || meta.kind !== "ontology_cohort" || meta.cohort_kind !== "owner_agent_private" || meta.cohort_id !== cohortId(config.ownerNpub, config.agentNpub, config.assignmentEpoch)) {
    throw new TopicsRefusal("not_cohort_channel", "The configured channel is not this owner and Chief of Staff's private index cohort for the configured epoch.");
  }
  const members = await listAll(transport, `${base}/members`, "members");
  const owners = members.filter((m) => memberNpub(m) === config.ownerNpub);
  const agents = members.filter((m) => memberNpub(m) === config.agentNpub);
  if (owners.length !== 1 || agents.length !== 1 || config.ownerNpub === config.agentNpub)
    throw new TopicsRefusal("access_unverifiable", "Owner and Chief of Staff must be distinct current workspace members.");
  const ownerId = memberId(owners[0]);
  const agentId = memberId(agents[0]);
  let grants;
  try {
    const body = await transport.request("GET", `${base}/channels/${encodeURIComponent(config.channelId)}/grants`);
    if (!Array.isArray(body.grants) || body.partial === true || body.complete === false || body.has_more === true || body.next_cursor)
      throw new TopicsRefusal("access_unverifiable", "Incomplete channel grants.");
    grants = body.grants;
  } catch (error) {
    if (error instanceof TopicsRequestError && error.status === 403) {
      return { level: "server_enforced", viewerNpub, role, channelName: channel.name ?? null, note: "channel grants are not readable by this identity; the server enforces row access" };
    }
    throw error;
  }
  const seen = new Set;
  for (const grant of grants) {
    const principalId = grant.principal?.actor_id ?? grant.principal?.id ?? grant.principal_id;
    const actorGrant = (grant.principal_type === "actor" || grant.principal_type === "person") && (grant.stored_principal_type ?? "actor") === "actor";
    if (!actorGrant || !principalId || seen.has(principalId) || principalId !== ownerId && principalId !== agentId) {
      throw new TopicsRefusal("channel_not_private", "The cohort channel grants access beyond the owner and assigned Chief of Staff.");
    }
    if (!Array.isArray(grant.permissions) || !grant.permissions.includes("channel.read"))
      throw new TopicsRefusal("access_unverifiable", "A cohort grant lacks channel.read.");
    seen.add(principalId);
  }
  if (!ownerId || !agentId || !seen.has(ownerId) || !seen.has(agentId))
    throw new TopicsRefusal("access_lost", "The owner or Chief of Staff grant on the cohort channel is missing.");
  return { level: "grants_verified", viewerNpub, role, channelName: channel.name ?? null };
}

// src/topics/render.ts
var day = (iso) => iso ? iso.slice(0, 10) : "unknown";
function renderFind(result, index) {
  const lines = [];
  lines.push(`Index: ${index.topics} topics, ${index.evidence} evidence; last indexed ${index.last_indexed_at ?? "never"}${index.stale ? " (STALE)" : ""}; keywords ${index.keywords_available ? "available" : "not yet installed (schema v5 pending)"}`);
  if (index.refresh_error)
    lines.push(`Refresh failed, using the existing copy: ${index.refresh_error}`);
  if (result.cap.hit)
    lines.push(`Showing ${result.results.length} of ${result.cap.total_matches} matches (cap ${result.cap.limit} hit; raise --limit or narrow --terms).`);
  if (!result.results.length)
    lines.push("No topics matched.");
  result.results.forEach((r, i) => lines.push(...renderResult(r, i + 1)));
  return lines.join(`
`);
}
function renderResult(r, n) {
  const why = r.matched.map((m) => `${m.search}:${m.mode}:"${m.term}"`).join(", ") || "filter";
  return [
    `${n}. ${r.name} [${r.kind}]${r.archived ? " (archived)" : ""}  id=${r.topic_id}`,
    `   matched: ${why}`,
    `   fresh: source ${day(r.freshness.latest_source_at)}, activity ${day(r.freshness.activity_at)} (${r.freshness.activity_basis}), topic updated ${day(r.freshness.topic_updated_at)}; evidence ${r.evidence_count}`,
    ...r.purpose ? [`   purpose: ${r.purpose.slice(0, 200)}`] : [],
    ...r.sources.map((s) => `   source: ${s.source_type} "${s.title.slice(0, 80)}" ${day(s.source_time)} [${s.author_kind}] -> ${s.open}`)
  ];
}

// src/topics/search.ts
var WEIGHT = {
  name_exact: 100,
  name_prefix: 80,
  name_words: 62,
  alias_exact: 90,
  alias_words: 70,
  keyword_exact: 72,
  keyword_words: 56,
  description: 30,
  evidence: 20
};
function parseTerms(input) {
  return [...new Set((input ?? "").split(",").map((t) => t.trim().toLowerCase().replace(/\s+/g, " ")).filter(Boolean))];
}
function parseWindow(input) {
  if (!input)
    return null;
  const match = /^(\d+)\s*([mhdw])$/i.exec(input.trim());
  if (!match)
    throw new Error(`Invalid --window ${input}; use forms like 90m, 12h, 7d, 2w.`);
  const unit = { m: 60000, h: 3600000, d: 86400000, w: 604800000 }[match[2].toLowerCase()];
  return Number(match[1]) * unit;
}
var words = (term) => term.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
function ftsQuery(term, column) {
  const parts = words(term).map((w) => `"${w.replace(/"/g, '""')}"`);
  if (!parts.length)
    return null;
  const phrase = parts.length === 1 ? parts[0] : `(${parts.join(" ")})`;
  return column ? `{${column}} : ${phrase}` : phrase;
}
function ftsTopics(store, term, columns, kind, mode, weight) {
  const q = ftsQuery(term, columns.join(" "));
  if (!q)
    return [];
  const rows = store.db.query("SELECT t.key AS key FROM topics_fts f JOIN topics t ON t.rowid = f.rowid WHERE topics_fts MATCH ?").all(q);
  return rows.map((r) => ({ topicKey: r.key, hit: { search: kind, mode, term }, weight }));
}
var searchName = async (store, term) => {
  const exact = store.db.query("SELECT key FROM topics WHERE name_norm = ?").all(term);
  const prefix = store.db.query("SELECT key FROM topics WHERE name_norm LIKE ? ESCAPE '\\'").all(`${term.replace(/[\\%_]/g, "\\$&")}%`);
  return [
    ...exact.map((r) => ({ topicKey: r.key, hit: { search: "name", mode: "exact", term }, weight: WEIGHT.name_exact })),
    ...prefix.map((r) => ({ topicKey: r.key, hit: { search: "name", mode: "prefix", term }, weight: WEIGHT.name_prefix })),
    ...ftsTopics(store, term, ["name"], "name", "words", WEIGHT.name_words)
  ];
};
var searchAlias = async (store, term) => [
  ...store.db.query("SELECT key FROM topics WHERE aliases_norm LIKE ? ESCAPE '\\'").all(`%|${term.replace(/[\\%_]/g, "\\$&")}|%`).map((r) => ({ topicKey: r.key, hit: { search: "alias", mode: "exact", term }, weight: WEIGHT.alias_exact })),
  ...ftsTopics(store, term, ["aliases"], "alias", "words", WEIGHT.alias_words)
];
var searchKeywords = async (store, term) => [
  ...store.db.query("SELECT key FROM topics WHERE keywords_norm LIKE ? ESCAPE '\\'").all(`%|${term.replace(/[\\%_]/g, "\\$&")}|%`).map((r) => ({ topicKey: r.key, hit: { search: "keyword", mode: "exact", term }, weight: WEIGHT.keyword_exact })),
  ...ftsTopics(store, term, ["keywords"], "keyword", "words", WEIGHT.keyword_words)
];
var searchDescription = async (store, term) => ftsTopics(store, term, ["description", "purpose"], "description", "words", WEIGHT.description);
var searchEvidence = async (store, term) => {
  const q = ftsQuery(term, null);
  if (!q)
    return [];
  const rows = store.db.query("SELECT e.key AS ekey, e.topic_key AS topic FROM evidence_fts f JOIN evidence e ON e.rowid = f.rowid WHERE evidence_fts MATCH ?").all(q);
  return rows.map((r) => ({ topicKey: r.topic, evidenceKey: r.ekey, hit: { search: "evidence", mode: "title_or_explanation", term }, weight: WEIGHT.evidence }));
};
function activityOf(topic, latestSource) {
  if (latestSource)
    return { at: latestSource, basis: "source_event" };
  if (topic.last_human_activity_at)
    return { at: topic.last_human_activity_at, basis: "last_human_activity" };
  return { at: topic.changed_at ? new Date(topic.changed_at).toISOString() : null, basis: "index_time" };
}
async function findTopics(store, options) {
  const limit = Math.max(1, Math.min(options.limit ?? 10, 50));
  const now = options.now ?? Date.now();
  const terms = options.terms;
  const searches = terms.flatMap((term) => [searchName(store, term), searchAlias(store, term), searchKeywords(store, term), searchDescription(store, term), searchEvidence(store, term)]);
  const hits = (await Promise.all(searches)).flat();
  const topicRows = new Map(store.db.query("SELECT key,name,kind,archived,aliases_json,keywords_json,purpose,description,broader_topic_id,topic_updated_at,last_human_activity_at,changed_at FROM topics").all().map((t) => [t.key, t]));
  const evidenceByTopic = new Map;
  for (const e of store.db.query("SELECT key,topic_key,source_type,record_id,channel_id,thread_id,title,source_time,ingested_at,author_kind,score_bp,changed_at FROM evidence ORDER BY score_bp DESC").all()) {
    const list = evidenceByTopic.get(e.topic_key) ?? [];
    list.push(e);
    evidenceByTopic.set(e.topic_key, list);
  }
  const merged = new Map;
  if (terms.length) {
    for (const hit of hits) {
      if (!topicRows.has(hit.topicKey))
        continue;
      const entry = merged.get(hit.topicKey) ?? { best: new Map, evidence: new Set };
      const id = `${hit.hit.search}|${hit.hit.term}`;
      if (!entry.best.has(id) || entry.best.get(id).weight < hit.weight)
        entry.best.set(id, hit);
      if (hit.evidenceKey)
        entry.evidence.add(hit.evidenceKey);
      merged.set(hit.topicKey, entry);
    }
  } else {
    for (const key of topicRows.keys())
      merged.set(key, { best: new Map, evidence: new Set });
  }
  const parentOfTarget = options.parentOf ? topicRows.get(options.parentOf)?.broader_topic_id ?? "\x00" : null;
  const results = [];
  for (const [key, entry] of merged) {
    const topic = topicRows.get(key);
    if (!options.includeArchived && topic.archived)
      continue;
    if (options.kind && topic.kind !== options.kind)
      continue;
    if (options.childOf && topic.broader_topic_id !== options.childOf)
      continue;
    if (parentOfTarget !== null && key !== parentOfTarget)
      continue;
    const evidence = evidenceByTopic.get(key) ?? [];
    const latestSource = evidence.map((e) => e.source_time).filter((t) => Boolean(t)).sort().at(-1) ?? null;
    const activity = activityOf(topic, latestSource);
    if (options.windowMs && (!activity.at || now - Date.parse(activity.at) > options.windowMs))
      continue;
    const matched = [...entry.best.values()].map((h) => h.hit);
    const identityScore = [...entry.best.values()].filter((h) => h.hit.search !== "description" && h.hit.search !== "evidence").reduce((sum, h) => sum + h.weight, 0);
    const contextScore = [...entry.best.values()].filter((h) => h.hit.search === "description").reduce((sum, h) => sum + h.weight, 0) + (entry.evidence.size ? WEIGHT.evidence + Math.min(entry.evidence.size - 1, 5) * 2 : 0);
    results.push({
      topic_id: key,
      name: topic.name,
      kind: topic.kind,
      archived: topic.archived === 1,
      matched,
      score: identityScore + contextScore,
      tier: identityScore > 0 ? "identity" : "context",
      freshness: { topic_updated_at: topic.topic_updated_at, latest_source_at: latestSource, last_human_activity_at: topic.last_human_activity_at, activity_at: activity.at, activity_basis: activity.basis },
      evidence_count: evidence.length,
      evidence_matched: entry.evidence.size,
      parent_topic_id: topic.broader_topic_id,
      keywords: JSON.parse(topic.keywords_json || "[]"),
      aliases: JSON.parse(topic.aliases_json || "[]"),
      purpose: topic.purpose || topic.description,
      sources: evidence.slice().sort((a, b) => (b.source_time ?? "").localeCompare(a.source_time ?? "")).slice(0, 3).map(toLink)
    });
  }
  results.sort((a, b) => (a.tier === b.tier ? 0 : a.tier === "identity" ? -1 : 1) || b.score - a.score || (b.freshness.activity_at ?? "").localeCompare(a.freshness.activity_at ?? "") || a.name.localeCompare(b.name));
  return {
    terms,
    filters: { window_ms: options.windowMs ?? null, kind: options.kind ?? null, child_of: options.childOf ?? null, parent_of: options.parentOf ?? null },
    cap: { limit, hit: results.length > limit, total_matches: results.length },
    results: results.slice(0, limit),
    searches_run: terms.length ? ["name", "alias", "keyword", "description", "evidence"] : ["filters_only"]
  };
}
function toLink(e) {
  return { evidence_id: e.key, source_type: e.source_type, record_id: e.record_id, channel_id: e.channel_id, thread_id: e.thread_id, title: e.title, source_time: e.source_time, author_kind: e.author_kind, open: `ambulando topics source ${e.key}` };
}

// src/topics/store.ts
import { Database as Database4 } from "bun:sqlite";
import { chmodSync as chmodSync2, existsSync as existsSync2, mkdirSync as mkdirSync5 } from "fs";
import path2 from "path";
var parseJson = (text) => {
  try {
    const value = typeof text === "string" && text ? JSON.parse(text) : {};
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
};
var strings = (value) => Array.isArray(value) ? value.filter((v) => typeof v === "string" && v.trim() !== "").map((v) => v.trim()) : [];
var iso = (value) => {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
    return null;
  return new Date(value).toISOString();
};
var parseArray = (text) => {
  try {
    const value = typeof text === "string" && text ? JSON.parse(text) : [];
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
};
var keywordWords = (items) => items.map((k) => typeof k === "string" ? k : k && typeof k === "object" ? k.keyword ?? k.text : null).filter((k) => typeof k === "string" && k.trim() !== "").map((k) => k.trim());
function topicFromRow(row) {
  const body = parseJson(row.body_json);
  return {
    key: String(row.topic_key),
    name: String(row.name ?? row.topic_key),
    kind: String(row.kind ?? ""),
    aliases: strings(parseArray(row.aliases_json)),
    keywords: [...new Set(keywordWords(parseArray(row.keywords_json)))],
    description: String(row.description ?? ""),
    purpose: typeof body.purpose === "string" ? body.purpose : "",
    role: typeof body.role === "string" ? body.role : null,
    archived: row.archived === true,
    broaderTopicId: typeof body.broader_topic_id === "string" ? body.broader_topic_id : null,
    topicUpdatedAt: iso(row.topic_updated_at),
    lastHumanActivityAt: iso(row.last_human_activity_at),
    meaningfulActivityAt: iso(body.meaningful_activity_at),
    changedAt: typeof row.changed_at === "string" ? row.changed_at : null,
    sourceOrigin: typeof row.source_origin === "string" ? row.source_origin : null
  };
}
function evidenceFromRow(row) {
  const body = parseJson(row.body_json);
  const sourceTime = iso(body.source_event_at) ?? iso(body.source_edited_at) ?? iso(row.evidence_updated_at);
  const kind = row.source_author_kind;
  return {
    key: String(row.evidence_key),
    topicKey: String(row.topic_key),
    sourceType: String(row.source_type ?? ""),
    recordId: String(row.record_id ?? ""),
    channelId: row.channel_id ?? null,
    channelName: row.channel_name ?? null,
    threadId: row.thread_id ?? null,
    title: String(row.source_title ?? ""),
    explanation: String(row.explanation ?? ""),
    scoreBp: Number(row.score_bp) || 0,
    status: String(row.status ?? ""),
    pinned: row.pinned === true,
    sourceTime,
    ingestedAt: iso(body.ingested_at),
    authorKind: kind === "human" || kind === "agent" ? kind : "unknown",
    changedAt: typeof row.changed_at === "string" ? row.changed_at : null
  };
}
var topicIsGone = (row) => Boolean(row.deleted_at) || row.visible === false || Boolean(row.merged_into);
var evidenceIsGone = (row) => Boolean(row.deleted_at) || row.visible === false || row.status === "deleted";

class TopicStore {
  dbPath;
  db;
  constructor(dbPath) {
    this.dbPath = dbPath;
    if (dbPath !== ":memory:") {
      mkdirSync5(path2.dirname(dbPath), { recursive: true, mode: 448 });
    }
    this.db = new Database4(dbPath, { create: true });
    if (dbPath !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
      for (const suffix of ["", "-wal", "-shm"])
        if (existsSync2(dbPath + suffix))
          chmodSync2(dbPath + suffix, 384);
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS topics (
        key TEXT PRIMARY KEY, name TEXT NOT NULL, name_norm TEXT NOT NULL, kind TEXT NOT NULL,
        aliases_norm TEXT NOT NULL, keywords_norm TEXT NOT NULL, aliases_json TEXT NOT NULL, keywords_json TEXT NOT NULL,
        description TEXT NOT NULL, purpose TEXT NOT NULL, role TEXT, archived INTEGER NOT NULL, broader_topic_id TEXT,
        topic_updated_at TEXT, last_human_activity_at TEXT, meaningful_activity_at TEXT, changed_at TEXT, source_origin TEXT
      );
      CREATE TABLE IF NOT EXISTS evidence (
        key TEXT PRIMARY KEY, topic_key TEXT NOT NULL, source_type TEXT NOT NULL, record_id TEXT NOT NULL, channel_id TEXT,
        channel_name TEXT, thread_id TEXT, title TEXT NOT NULL, explanation TEXT NOT NULL, score_bp INTEGER NOT NULL,
        status TEXT NOT NULL, pinned INTEGER NOT NULL, source_time TEXT, ingested_at TEXT, author_kind TEXT NOT NULL, changed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_evidence_topic ON evidence(topic_key);
      CREATE INDEX IF NOT EXISTS idx_topics_broader ON topics(broader_topic_id);
      CREATE VIRTUAL TABLE IF NOT EXISTS topics_fts USING fts5(name, aliases, keywords, description, purpose, tokenize = 'porter unicode61');
      CREATE VIRTUAL TABLE IF NOT EXISTS evidence_fts USING fts5(title, explanation, tokenize = 'porter unicode61');
    `);
  }
  close() {
    this.db.close();
  }
  getMeta(key) {
    const row = this.db.query("SELECT value FROM meta WHERE key = ?").get(key);
    return row?.value ?? null;
  }
  setMeta(key, value) {
    this.db.query("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }
  clear() {
    this.db.exec("DELETE FROM topics; DELETE FROM evidence; DELETE FROM topics_fts; DELETE FROM evidence_fts; DELETE FROM meta;");
  }
  applyTopicRows(rows) {
    let upserted = 0;
    let removed = 0;
    this.db.transaction(() => {
      for (const row of rows) {
        if (topicIsGone(row)) {
          removed += this.removeTopic(String(row.topic_key));
          continue;
        }
        this.upsertTopic(topicFromRow(row));
        upserted++;
      }
    })();
    return { upserted, removed };
  }
  applyEvidenceRows(rows) {
    let upserted = 0;
    let removed = 0;
    this.db.transaction(() => {
      for (const row of rows) {
        if (evidenceIsGone(row)) {
          removed += this.removeEvidence(String(row.evidence_key));
          continue;
        }
        this.upsertEvidence(evidenceFromRow(row));
        upserted++;
      }
    })();
    return { upserted, removed };
  }
  upsertTopic(t) {
    const norm = (s) => s.toLowerCase().trim();
    this.db.query(`INSERT INTO topics(key,name,name_norm,kind,aliases_norm,keywords_norm,aliases_json,keywords_json,description,purpose,role,archived,broader_topic_id,topic_updated_at,last_human_activity_at,meaningful_activity_at,changed_at,source_origin)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET name=excluded.name,name_norm=excluded.name_norm,kind=excluded.kind,aliases_norm=excluded.aliases_norm,keywords_norm=excluded.keywords_norm,aliases_json=excluded.aliases_json,keywords_json=excluded.keywords_json,description=excluded.description,purpose=excluded.purpose,role=excluded.role,archived=excluded.archived,broader_topic_id=excluded.broader_topic_id,topic_updated_at=excluded.topic_updated_at,last_human_activity_at=excluded.last_human_activity_at,meaningful_activity_at=excluded.meaningful_activity_at,changed_at=excluded.changed_at,source_origin=excluded.source_origin`).run(t.key, t.name, norm(t.name), t.kind, `|${t.aliases.map(norm).join("|")}|`, `|${t.keywords.map(norm).join("|")}|`, JSON.stringify(t.aliases), JSON.stringify(t.keywords), t.description, t.purpose, t.role, t.archived ? 1 : 0, t.broaderTopicId, t.topicUpdatedAt, t.lastHumanActivityAt, t.meaningfulActivityAt, t.changedAt, t.sourceOrigin);
    const rowid = this.db.query("SELECT rowid AS id FROM topics WHERE key = ?").get(t.key).id;
    this.db.query("DELETE FROM topics_fts WHERE rowid = ?").run(rowid);
    this.db.query("INSERT INTO topics_fts(rowid,name,aliases,keywords,description,purpose) VALUES(?,?,?,?,?,?)").run(rowid, t.name, t.aliases.join(`
`), t.keywords.join(`
`), t.description, t.purpose);
  }
  upsertEvidence(e) {
    this.db.query(`INSERT INTO evidence(key,topic_key,source_type,record_id,channel_id,channel_name,thread_id,title,explanation,score_bp,status,pinned,source_time,ingested_at,author_kind,changed_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET topic_key=excluded.topic_key,source_type=excluded.source_type,record_id=excluded.record_id,channel_id=excluded.channel_id,channel_name=excluded.channel_name,thread_id=excluded.thread_id,title=excluded.title,explanation=excluded.explanation,score_bp=excluded.score_bp,status=excluded.status,pinned=excluded.pinned,source_time=excluded.source_time,ingested_at=excluded.ingested_at,author_kind=excluded.author_kind,changed_at=excluded.changed_at`).run(e.key, e.topicKey, e.sourceType, e.recordId, e.channelId, e.channelName, e.threadId, e.title, e.explanation, e.scoreBp, e.status, e.pinned ? 1 : 0, e.sourceTime, e.ingestedAt, e.authorKind, e.changedAt);
    const rowid = this.db.query("SELECT rowid AS id FROM evidence WHERE key = ?").get(e.key).id;
    this.db.query("DELETE FROM evidence_fts WHERE rowid = ?").run(rowid);
    this.db.query("INSERT INTO evidence_fts(rowid,title,explanation) VALUES(?,?,?)").run(rowid, e.title, e.explanation);
  }
  removeTopic(key) {
    const row = this.db.query("SELECT rowid AS id FROM topics WHERE key = ?").get(key);
    if (!row)
      return 0;
    this.db.query("DELETE FROM topics_fts WHERE rowid = ?").run(row.id);
    this.db.query("DELETE FROM topics WHERE key = ?").run(key);
    return 1;
  }
  removeEvidence(key) {
    const row = this.db.query("SELECT rowid AS id FROM evidence WHERE key = ?").get(key);
    if (!row)
      return 0;
    this.db.query("DELETE FROM evidence_fts WHERE rowid = ?").run(row.id);
    this.db.query("DELETE FROM evidence WHERE key = ?").run(key);
    return 1;
  }
  retainOnly(table, keys) {
    const existing = this.db.query(`SELECT key FROM ${table}`).all().map((r) => r.key);
    let removed = 0;
    this.db.transaction(() => {
      for (const key of existing)
        if (!keys.has(key))
          removed += table === "topics" ? this.removeTopic(key) : this.removeEvidence(key);
    })();
    return removed;
  }
  counts() {
    return {
      topics: this.db.query("SELECT count(*) AS n FROM topics").get().n,
      evidence: this.db.query("SELECT count(*) AS n FROM evidence").get().n
    };
  }
}

// src/topics/sync.ts
var FULL_REFRESH_MS = 24 * 60 * 60 * 1000;
var AUTO_REFRESH_MS = 5 * 60 * 1000;
var OVERLAP_MS = 10 * 60 * 1000;
var PAGE = 200;
var TABLES = ["cos_topics", "cos_evidence"];
var appBase = (workspaceId, appNpub) => `/api/v5/workspaces/${encodeURIComponent(workspaceId.toLowerCase())}/apps/${encodeURIComponent(appNpub)}`;
function needsFullRefresh(store, now = Date.now()) {
  const last = Date.parse(store.getMeta("last_full_at") ?? "");
  return !Number.isFinite(last) || now - last >= FULL_REFRESH_MS;
}
function indexAgeMs(store, now = Date.now()) {
  const last = Date.parse(store.getMeta("last_indexed_at") ?? "");
  return Number.isFinite(last) ? now - last : null;
}
async function refreshIndex(input) {
  const { store, transport, config, appNpub } = input;
  const now = input.now ?? Date.now;
  const started = now();
  const base = appBase(config.workspaceId, appNpub);
  let capabilities;
  try {
    const installed = await transport.request("GET", `${base}/capabilities`);
    capabilities = await transport.request("GET", `${base}/capabilities`, undefined, { "x-nstack-app-data-manifest-version": String(installed.storage_manifest_version ?? "") });
  } catch (error) {
    throw accessOr(error, store);
  }
  const byName = new Map((capabilities.tables ?? []).map((t) => [t.name, t]));
  for (const table of TABLES) {
    if (byName.get(table)?.binding?.state !== "active")
      throw new TopicsRefusal("tables_not_active", `${table} is not an active App Data table in this workspace.`);
  }
  const schemaVersion = String(capabilities.storage_manifest_version ?? "");
  const headers = { "x-nstack-app-data-manifest-version": schemaVersion };
  const full = Boolean(input.full) || needsFullRefresh(store, now());
  const stats = { mode: full ? "full" : "delta", topicsRead: 0, evidenceRead: 0, removed: 0, pages: 0, durationMs: 0, schemaVersion, hasKeywordsColumn: false };
  const cursors = {};
  for (const table of TABLES) {
    const stored = store.getMeta(`cursor_${table}`);
    const since = !full && stored ? new Date(Date.parse(stored) - OVERLAP_MS).toISOString() : null;
    const seen = new Set;
    let maxChanged = stored;
    let after;
    const cursorsSeen = new Set;
    for (let page = 0;page < 5000; page++) {
      const where = [{ column: "container_id", op: "eq", value: config.channelId }];
      if (since)
        where.push({ column: "changed_at", op: "gt", value: since });
      let res;
      try {
        res = await transport.request("POST", `${base}/tables/${table}/query`, { where, order: [{ column: "changed_at", direction: "asc" }], limit: PAGE, ...after ? { after } : {} }, headers);
      } catch (error) {
        throw accessOr(error, store);
      }
      if (!Array.isArray(res.rows))
        throw new Error(`Incomplete ${table} query.`);
      stats.pages++;
      const rows = res.rows.filter((row) => row.container_id === config.channelId);
      if (table === "cos_topics" && rows.some((row) => ("keywords_json" in row)))
        stats.hasKeywordsColumn = true;
      const key = table === "cos_topics" ? "topic_key" : "evidence_key";
      for (const row of rows) {
        seen.add(String(row[key]));
        if (typeof row.changed_at === "string" && (!maxChanged || Date.parse(row.changed_at) > Date.parse(maxChanged)))
          maxChanged = row.changed_at;
      }
      const result = table === "cos_topics" ? store.applyTopicRows(rows) : store.applyEvidenceRows(rows);
      if (table === "cos_topics")
        stats.topicsRead += rows.length;
      else
        stats.evidenceRead += rows.length;
      stats.removed += result.removed;
      if (!res.has_more)
        break;
      if (!res.after || cursorsSeen.has(res.after) || rows.length === 0)
        throw new Error(`Invalid ${table} pagination cursor.`);
      cursorsSeen.add(res.after);
      after = res.after;
    }
    if (full) {
      stats.removed += store.retainOnly(table === "cos_topics" ? "topics" : "evidence", seen);
    }
    cursors[table] = maxChanged;
  }
  const finished = new Date(now()).toISOString();
  for (const table of TABLES)
    if (cursors[table])
      store.setMeta(`cursor_${table}`, cursors[table]);
  store.setMeta("last_indexed_at", finished);
  if (full)
    store.setMeta("last_full_at", finished);
  store.setMeta("schema_version", schemaVersion);
  if (full || stats.hasKeywordsColumn)
    store.setMeta("has_keywords_column", stats.hasKeywordsColumn ? "1" : "0");
  stats.durationMs = now() - started;
  return stats;
}
function accessOr(error, store) {
  if (error instanceof TopicsRequestError && [401, 403, 404].includes(error.status)) {
    store.clear();
    return new TopicsRefusal("access_lost", `Access to the topic index was lost (${error.status} ${error.code}); the local copy was cleared.`);
  }
  return error;
}

// src/topics/cli.ts
var ACCESS_RECHECK_MS = 10 * 60 * 1000;
var COMMANDS = {
  init: ["owner", "agent", "epoch", "channel"],
  find: ["terms", "window", "kind", "limit", "child-of", "parent-of", "include-archived", "no-refresh", "refresh", "full"],
  show: ["children", "evidence", "no-refresh"],
  source: ["no-refresh"],
  status: ["refresh", "full"],
  clear: []
};
var BOOLEAN = new Set(["json", "help", "children", "evidence", "include-archived", "no-refresh", "refresh", "full"]);
function parseTopicsArgs(argv) {
  const [command, ...rest] = argv;
  if (!command || !(command in COMMANDS))
    throw new Error(`Unknown topics command: ${command ?? "(none)"}. Use find, show, source, status, init or clear.`);
  const allowed = new Set([...COMMANDS[command], "json", "help", "workspace"]);
  const flags = new Map;
  const positionals = [];
  for (let i = 0;i < rest.length; i++) {
    const arg = rest[i];
    if (!arg.startsWith("--")) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (!allowed.has(name))
      throw new Error(`Unsupported option ${arg} for topics ${command}.`);
    if (flags.has(name))
      throw new Error(`Duplicate option ${arg}.`);
    if (BOOLEAN.has(name)) {
      flags.set(name, true);
      continue;
    }
    const value = rest[++i];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`${arg} requires a value.`);
    flags.set(name, value);
  }
  return { command, positionals, flags };
}
async function defaultSession() {
  const sessionId = Bun.env.SESSION_ID;
  if (!sessionId || !Bun.env.WINGMAN_CAPABILITY?.trim())
    throw new TopicsRefusal("no_capability", "The topic index needs a bound agent session (capability broker); no session capability is available.");
  await Promise.resolve().then(() => init_cli());
  const context = await fetchFlightDeckDispatchContext({ sessionId, wingmanUrl: Bun.env.WINGMAN_URL ?? null });
  const workspace = context.workspace ?? {};
  if (!workspace.workspaceId || !workspace.backendBaseUrl || !workspace.sourceAppNpub)
    throw new TopicsRefusal("no_workspace_context", "This session has no workspace routing (workspace, backend or app).");
  const identity = await readCapabilityIdentity().catch(() => null);
  return { workspaceId: workspace.workspaceId, origin: workspace.backendBaseUrl, appNpub: workspace.sourceAppNpub, viewerNpub: identity?.botNpub ?? null };
}
async function defaultOpenSource(args) {
  await Promise.resolve().then(() => init_cli());
  let out = "";
  let err = "";
  const result = await runFlightDeckPgCli(args, { stdout: (t) => {
    out += t;
  }, stderr: (t) => {
    err += t;
  } });
  if (result.exitCode !== 0)
    throw new Error(err || "source read failed");
  return out;
}
var stripCohortPrefix = (id) => id.replace(/^[a-f0-9]{10}\./, "");
async function runTopicsCli(argv, io, deps = {}) {
  const asJson = argv.includes("--json");
  const fail = (code, message, exit = 1) => {
    io.stderr(asJson ? JSON.stringify({ ok: false, error: { code, message } }, null, 2) : `${code}: ${message}`);
    return exit;
  };
  try {
    const { command, positionals, flags } = parseTopicsArgs(argv);
    const dataDir = deps.dataDir ?? topicsDataDir();
    const now = deps.now ?? Date.now;
    const session = await (deps.session ?? defaultSession)();
    if (flags.has("workspace") && String(flags.get("workspace")).toLowerCase() !== session.workspaceId.toLowerCase()) {
      throw new TopicsRefusal("outside_workspace", "--workspace does not match this session's workspace; the topic index only runs in the owner's own workspace.");
    }
    const transport = (deps.transport ?? ((origin) => createBrokerTransport({ origin })))(session.origin);
    if (command === "init")
      return initCommand(flags, session, transport, dataDir, io, asJson);
    const config = loadTopicsConfig(dataDir);
    checkLocalAccess(config, session.workspaceId, session.viewerNpub);
    const dbPath = storePathFor(dataDir, { workspaceId: config.workspaceId, viewerNpub: session.viewerNpub, origin: session.origin, channelId: config.channelId });
    if (command === "clear") {
      const removed = clearStoreFiles(dbPath);
      io.stdout(asJson ? JSON.stringify({ ok: true, removed_files: removed }) : `Cleared the local topic index (${removed} files).`);
      return 0;
    }
    const store = new TopicStore(dbPath);
    try {
      const access = await ensureAccess({ store, transport, config, session, now, dbPath });
      const refresh = await maybeRefresh({ store, transport, config, session, flags, command, now });
      const index = indexInfo(store, access, refresh, now());
      if (command === "status")
        return emit(io, true, { ok: true, index }, "");
      if (command === "find") {
        const terms = parseTerms(flags.get("terms"));
        const windowMs = parseWindow(flags.get("window"));
        const kind = flags.get("kind") ?? null;
        const childOf = flags.get("child-of") ? stripCohortPrefix(String(flags.get("child-of"))) : null;
        const parentOf = flags.get("parent-of") ? stripCohortPrefix(String(flags.get("parent-of"))) : null;
        if (!terms.length && !windowMs && !kind && !childOf && !parentOf)
          throw new Error("topics find needs --terms or at least one filter (--window, --kind, --child-of, --parent-of).");
        const limit = flags.get("limit") ? Number(flags.get("limit")) : 10;
        if (!Number.isSafeInteger(limit) || limit < 1)
          throw new Error("--limit must be a positive integer.");
        const started = now();
        const result = await findTopics(store, { terms, windowMs, kind, childOf, parentOf, limit, includeArchived: flags.has("include-archived"), now: now() });
        const payload = { ok: true, ...result, search_ms: now() - started, index };
        return emit(io, asJson, payload, renderFind(result, index));
      }
      if (command === "show")
        return showCommand(store, positionals[0], flags, index, io, asJson);
      return sourceCommand(store, positionals[0], config, deps.openSource ?? defaultOpenSource, io);
    } finally {
      store.close();
    }
  } catch (error) {
    if (error instanceof TopicsRefusal)
      return fail(error.code, error.message, 2);
    return fail("error", error instanceof Error ? error.message : String(error));
  }
}
function emit(io, asJson, payload, text) {
  io.stdout(asJson ? JSON.stringify(payload, null, 2) : text);
  return 0;
}
async function initCommand(flags, session, transport, dataDir, io, asJson) {
  const need = (name) => {
    const v = flags.get(name);
    if (typeof v !== "string")
      throw new Error(`topics init requires --${name}.`);
    return v;
  };
  const config = { workspaceId: session.workspaceId, ownerNpub: need("owner"), agentNpub: need("agent"), assignmentEpoch: Number(need("epoch")), channelId: need("channel") };
  if (!Number.isSafeInteger(config.assignmentEpoch) || config.assignmentEpoch < 1)
    throw new Error("--epoch must be a positive integer.");
  const access = await verifyTopicsAccess({ transport, config, contextWorkspaceId: session.workspaceId, viewerNpub: session.viewerNpub });
  saveTopicsConfig(dataDir, config);
  chmodSync3(dataDir, 448);
  const payload = { ok: true, configured: { ...config, cohort_id: cohortId(config.ownerNpub, config.agentNpub, config.assignmentEpoch) }, access };
  io.stdout(asJson ? JSON.stringify(payload, null, 2) : `Topic index configured for ${config.workspaceId} (access: ${access.level}, role: ${access.role}).`);
  return 0;
}
async function ensureAccess(input) {
  const { store, config, session, now } = input;
  const cached = store.getMeta("access");
  if (cached) {
    const parsed = JSON.parse(cached);
    if (now() - parsed.verified_at < ACCESS_RECHECK_MS && parsed.result.viewerNpub === session.viewerNpub)
      return parsed.result;
  }
  try {
    const result = await verifyTopicsAccess({ transport: input.transport, config, contextWorkspaceId: session.workspaceId, viewerNpub: session.viewerNpub });
    store.setMeta("access", JSON.stringify({ verified_at: now(), result }));
    return result;
  } catch (error) {
    if (error instanceof TopicsRefusal && ["access_lost", "channel_not_private", "not_cohort_channel"].includes(error.code))
      store.clear();
    throw error;
  }
}
async function maybeRefresh(input) {
  const { store, flags, now } = input;
  const age = indexAgeMs(store, now());
  const forced = flags.has("refresh") || flags.has("full");
  const due = age === null || age > AUTO_REFRESH_MS;
  if (flags.has("no-refresh") || !forced && !due || input.command === "status" && !forced) {
    if (age === null && input.command !== "status")
      throw new TopicsRefusal("no_index", "No local topic index yet; run without --no-refresh to build it.");
    return { stats: null, error: null };
  }
  try {
    return { stats: await refreshIndex({ store, transport: input.transport, config: input.config, appNpub: input.session.appNpub, full: flags.has("full"), now }), error: null };
  } catch (error) {
    if (error instanceof TopicsRefusal)
      throw error;
    if (age === null)
      throw error;
    return { stats: null, error: error instanceof Error ? error.message : String(error) };
  }
}
function indexInfo(store, access, refresh, now) {
  const counts = store.counts();
  const age = indexAgeMs(store, now);
  return {
    last_indexed_at: store.getMeta("last_indexed_at"),
    last_full_at: store.getMeta("last_full_at"),
    age_seconds: age === null ? null : Math.round(age / 1000),
    ...counts,
    schema_version: store.getMeta("schema_version"),
    keywords_available: store.getMeta("has_keywords_column") === "1",
    stale: age === null || age > AUTO_REFRESH_MS * 3 || Boolean(refresh.error),
    refreshed: refresh.stats ? { ...refresh.stats } : null,
    refresh_error: refresh.error,
    access: { level: access.level, role: access.role }
  };
}
function showCommand(store, idArg, flags, index, io, asJson) {
  if (!idArg)
    throw new Error("topics show requires a topic id.");
  const id = stripCohortPrefix(idArg);
  const topic = store.db.query("SELECT * FROM topics WHERE key = ?").get(id);
  if (!topic)
    throw new Error(`No topic ${id} in the local index.`);
  const evidence = store.db.query("SELECT * FROM evidence WHERE topic_key = ? ORDER BY COALESCE(source_time, '') DESC").all(id);
  const toEvidence = (e) => ({ ...toLink({ key: e.key, source_type: e.source_type, record_id: e.record_id, channel_id: e.channel_id, thread_id: e.thread_id, title: e.title, source_time: e.source_time, author_kind: e.author_kind }), explanation: e.explanation, score_bp: e.score_bp, status: e.status, pinned: e.pinned === 1 });
  const children = flags.has("children") ? store.db.query("SELECT key,name,kind FROM topics WHERE broader_topic_id = ? ORDER BY name").all(id) : undefined;
  const payload = {
    ok: true,
    topic: {
      topic_id: topic.key,
      name: topic.name,
      kind: topic.kind,
      role: topic.role,
      archived: topic.archived === 1,
      aliases: JSON.parse(topic.aliases_json),
      keywords: JSON.parse(topic.keywords_json),
      purpose: topic.purpose || topic.description,
      parent_topic_id: topic.broader_topic_id,
      source_origin: topic.source_origin,
      freshness: { topic_updated_at: topic.topic_updated_at, last_human_activity_at: topic.last_human_activity_at, latest_source_at: evidence.map((e) => e.source_time).filter(Boolean).sort().at(-1) ?? null },
      evidence_count: evidence.length
    },
    ...children ? { children: children.map((c) => ({ topic_id: c.key, name: c.name, kind: c.kind })) } : {},
    evidence: (flags.has("evidence") ? evidence : evidence.slice(0, 5)).map(toEvidence),
    evidence_truncated: !flags.has("evidence") && evidence.length > 5,
    index
  };
  io.stdout(JSON.stringify(payload, null, 2));
  return 0;
}
async function sourceCommand(store, idArg, config, open, io) {
  if (!idArg)
    throw new Error("topics source requires an evidence id.");
  const id = stripCohortPrefix(idArg);
  const e = store.db.query("SELECT * FROM evidence WHERE key = ?").get(id);
  if (!e)
    throw new Error(`No evidence ${id} in the local index.`);
  const command = e.source_type === "message" ? ["message", "show"] : e.source_type === "task" ? ["task", "show"] : e.source_type === "doc" ? ["doc", "show"] : e.source_type === "file" ? ["file", "show"] : null;
  if (!command)
    throw new Error(`Evidence ${id} has source type ${e.source_type}, which has no supported reader.`);
  const args = [...command, e.record_id, ...e.source_type === "doc" ? ["--body"] : [], "--workspace", config.workspaceId, "--json"];
  const record = JSON.parse(await open(args));
  io.stdout(JSON.stringify({ ok: true, evidence: { evidence_id: e.key, topic_id: e.topic_key, source_type: e.source_type, record_id: e.record_id, channel_id: e.channel_id, thread_id: e.thread_id, title: e.title, source_time: e.source_time, explanation: e.explanation, author_kind: e.author_kind }, record }, null, 2));
  return 0;
}

// clis/wingman.ts
function usage() {
  console.log(`Ambulando CLI (wingman compatible)

Usage:
  ambulando flightdeck <command> [options]
  ambulando forgejo issues <list|read|create|comment> [options]
  ambulando topics <find|show|source|status|init|clear> [options]
  ambulando dispatch [create|status|list|inbox|acknowledge|close|retry] [options]
  ambulando session queue list [--session <id>]
  ambulando session queue reconcile <item-id> --revision <revision> --claim-token <token> --resolution accepted|retry --reason <text>
  ambulando session queue consume <item-id> --revision <revision> --reason <incorporation>
  ambulando session queue acknowledge <item-id> --revision <revision> --reason <text>

The retired board/sync command path has been removed from production CLI handling.
Use the PG-native Flight Deck command group instead.`);
  process.exit(0);
}
async function main() {
  if (process.execArgv.includes("--check")) {
    return;
  }
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === "--help" || command === "help")
    usage();
  if (command === "session" && rest[0] === "queue") {
    process.exit(await runSessionQueueCli(rest.slice(1)));
  }
  if (command === "dispatch") {
    process.exit(await runDispatchCli(rest));
  }
  if (command === "topics") {
    process.exit(await runTopicsCli(rest, { stdout: (text) => console.log(text), stderr: (text) => console.error(text) }));
  }
  if (command === "forgejo") {
    const result = await runForgejoCli(rest, {
      stdout: (text) => console.log(text),
      stderr: (text) => console.error(text)
    });
    process.exit(result.exitCode);
  }
  if (command !== "flightdeck")
    throw new Error(`Unknown command: ${command}. Use ambulando --help.`);
  const result = await runFlightDeckPgCli(rest, {
    stdout: (text) => console.log(text),
    stderr: (text) => console.error(text)
  });
  process.exit(result.exitCode);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
