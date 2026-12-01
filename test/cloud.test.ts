// Đóng gói cloud (Phase J+): cổng/host/URL nội bộ suy từ biến môi trường.
// Local mặc định vẫn loopback 127.0.0.1:4177; host cloud cấp PORT thì bind
// 0.0.0.0 và lấy cổng từ PORT.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudMode,studioHost,studioPort,studioUrl} from '../src/io.ts';

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try { return fn(); }
  finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('mặc định local: cổng 4177, host loopback, không phải cloud mode', () => {
  withEnv({PORT: undefined, TWIST_PORT: undefined, TWIST_HOST: undefined}, () => {
    assert.equal(studioPort(), 4177);
    assert.equal(studioHost(), '127.0.0.1');
    assert.equal(cloudMode(), false);
    assert.equal(studioUrl(), 'http://127.0.0.1:4177');
  });
});

test('TWIST_PORT đổi cổng local, host vẫn loopback', () => {
  withEnv({PORT: undefined, TWIST_PORT: '5000', TWIST_HOST: undefined}, () => {
    assert.equal(studioPort(), 5000);
    assert.equal(studioHost(), '127.0.0.1');
    assert.equal(cloudMode(), false);
    assert.equal(studioUrl(), 'http://127.0.0.1:5000');
  });
});

test('PORT của host cloud thắng TWIST_PORT, bind 0.0.0.0', () => {
  withEnv({PORT: '8080', TWIST_PORT: '5000', TWIST_HOST: undefined}, () => {
    assert.equal(studioPort(), 8080);
    assert.equal(studioHost(), '0.0.0.0');
    assert.equal(cloudMode(), true);
    assert.equal(studioUrl(), 'http://127.0.0.1:8080');
  });
});

test('TWIST_HOST ghi đè cả local lẫn cloud', () => {
  withEnv({PORT: '8080', TWIST_PORT: undefined, TWIST_HOST: '127.0.0.1'}, () => {
    assert.equal(studioHost(), '127.0.0.1');
  });
  withEnv({PORT: undefined, TWIST_PORT: undefined, TWIST_HOST: '0.0.0.0'}, () => {
    assert.equal(studioHost(), '0.0.0.0');
  });
});

test('cổng sai (chữ, 0, quá lớn) thì về 4177, không crash', () => {
  for (const bad of ['abc', '0', '70000', '-5']) {
    withEnv({PORT: bad, TWIST_PORT: undefined}, () => {
      assert.equal(studioPort(), 4177);
    });
  }
  withEnv({PORT: '   ', TWIST_PORT: undefined}, () => {
    assert.equal(studioPort(), 4177);
    assert.equal(cloudMode(), false);
  });
});
