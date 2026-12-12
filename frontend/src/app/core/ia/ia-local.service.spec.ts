import {
  configuracion,
  esManifiesto,
  type ManifiestoIa,
  motivoSinIa,
  tamanoLegible,
} from './ia-local.service';

const MANIFIESTO: ManifiestoIa = {
  version: 1,
  modelo: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  revision: 'abc',
  base: 'modelos/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/abc/resolve/main/',
  biblioteca: 'bibliotecas/v0_2_87/Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm',
  bytes: 930_000_000,
  licencia: 'Apache-2.0',
  vramMB: 1630,
  contexto: 4096,
  integridad: {
    config: 'sha256-a',
    biblioteca: 'sha256-b',
    tokenizer: { 'tokenizer.json': 'sha256-c' },
  },
};

function adaptador(f16: boolean, bloque = 256 * 1024 * 1024) {
  return {
    features: { has: (x: string) => f16 && x === 'shader-f16' },
    limits: { maxStorageBufferBindingSize: bloque, maxBufferSize: bloque },
  };
}

describe('IA del celular', () => {
  it('muestra el tamaño como se lee', () => {
    expect(tamanoLegible(930_000_000)).toBe('887 MB');
    expect(tamanoLegible(1_300_000_000)).toBe('1,2 GB');
  });

  it('acepta solo un manifiesto completo', () => {
    expect(esManifiesto(MANIFIESTO)).toBe(true);
    expect(esManifiesto({ ...MANIFIESTO, base: 'modelos/x/' })).toBe(false);
    expect(esManifiesto({ ...MANIFIESTO, bytes: 0 })).toBe(false);
    expect(esManifiesto('<!doctype html>')).toBe(false);
    expect(esManifiesto(null)).toBe(false);
  });

  it('todo se baja del propio servidor, con su suma de control', () => {
    const c = configuracion(MANIFIESTO, 'https://talita.example');
    const r = c.model_list[0];
    expect(r.model).toBe(
      'https://talita.example/ia/modelos/Qwen2.5-1.5B-Instruct-q4f16_1-MLC/abc/resolve/main/',
    );
    expect(r.model_lib).toBe(
      'https://talita.example/ia/bibliotecas/v0_2_87/Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm',
    );
    expect(r.integrity?.onFailure).toBe('error');
    expect(r.integrity?.model_lib).toBe('sha256-b');
  });

  it('dice por qué un celular no puede', async () => {
    expect(await motivoSinIa({})).toContain('WebGPU');
    const gpu = (a: ReturnType<typeof adaptador> | null) => ({ requestAdapter: async () => a });
    expect(await motivoSinIa({ gpu: gpu(adaptador(true)), deviceMemory: 2 })).toContain('memoria');
    expect(await motivoSinIa({ gpu: gpu(null) })).toContain('placa de video');
    expect(await motivoSinIa({ gpu: gpu(adaptador(false)) })).toContain('no es compatible');
    expect(await motivoSinIa({ gpu: gpu(adaptador(true, 64 * 1024 * 1024)) })).toContain('memoria');
    expect(await motivoSinIa({ gpu: gpu(adaptador(true)), deviceMemory: 8 })).toBeNull();
  });
});
