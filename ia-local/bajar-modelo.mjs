#!/usr/bin/env node
/**
 * Baja la IA del celular de Talita Note para servirla desde /ia/ del propio
 * servidor (decisiones §33). Corre al construir la imagen de Docker, como los
 * pesos de Whisper (§19): en este paso no se manda ningún dato.
 *
 *   node ia-local/bajar-modelo.mjs <carpeta-destino>
 *
 * Deja en la carpeta:
 *   modelos/<modelo>/<revisión>/resolve/main/…  pesos, configuración y tokenizer
 *   bibliotecas/<versión>/<modelo>.wasm         programa WebGPU del modelo
 *   ia.json                                     manifiesto que lee la app
 *
 * Si algo falla (sin red, archivo distinto, etc.) borra lo bajado, avisa y sale
 * bien: la imagen se arma igual y la app ordena por palabras clave. Con
 * IA_ESTRICTO=1 falla el build.
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Qwen2.5-1.5B-Instruct (Apache 2.0) cuantizado por MLC para WebLLM 0.2.89. */
export const MODELO = {
  id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  repo: 'mlc-ai/Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
  // Revisión fija: el mismo modelo en cada build.
  revision: '9bd564b064631febf14deadcac492efb761d60c3',
  licencia: 'Apache-2.0',
  // Lo que pide WebLLM 0.2.89 para este modelo (prebuiltAppConfig).
  vramMB: 1630,
  contexto: 4096,
  biblioteca: {
    version: 'v0_2_87',
    archivo: 'Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm',
    url: 'https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_87/base/Qwen2-1.5B-Instruct-q4f16_1_cs1k-webgpu.wasm',
  },
};

const INTENTOS = 3;
const A_LA_VEZ = 4;

const sri = (hash) => `sha256-${hash.digest('base64')}`;

async function bajar(url, destino, bytesEsperados, md5Esperado) {
  for (let intento = 1; ; intento++) {
    try {
      const r = await fetch(url, { redirect: 'follow' });
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      await mkdir(dirname(destino), { recursive: true });
      const hash = createHash('sha256');
      const md5 = createHash('md5');
      const sumar = new Transform({
        transform(trozo, _cod, listo) {
          hash.update(trozo);
          md5.update(trozo);
          listo(null, trozo);
        },
      });
      await pipeline(Readable.fromWeb(r.body), sumar, createWriteStream(destino));
      const { size } = await stat(destino);
      if (bytesEsperados !== undefined && size !== bytesEsperados) {
        throw new Error(`tamaño ${size}, se esperaba ${bytesEsperados}`);
      }
      if (md5Esperado && md5.digest('hex') !== md5Esperado)
        throw new Error('la suma md5 no coincide');
      return { bytes: size, sri: sri(hash) };
    } catch (e) {
      if (intento >= INTENTOS) throw new Error(`${url.split('/').pop()}: ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 2000 * intento));
    }
  }
}

async function enParalelo(tareas, cuantas) {
  const resultados = [];
  let i = 0;
  await Promise.all(
    Array.from({ length: cuantas }, async () => {
      while (i < tareas.length) {
        const k = i++;
        resultados[k] = await tareas[k]();
      }
    }),
  );
  return resultados;
}

export async function bajarModelo(raiz) {
  const base = `modelos/${MODELO.id}/${MODELO.revision}/resolve/main/`;
  const carpeta = join(raiz, base);
  const remoto = `https://huggingface.co/${MODELO.repo}/resolve/${MODELO.revision}/`;
  let total = 0;

  const config = await bajar(
    remoto + 'mlc-chat-config.json',
    join(carpeta, 'mlc-chat-config.json'),
  );
  total += config.bytes;
  const chat = JSON.parse(await readFile(join(carpeta, 'mlc-chat-config.json'), 'utf8'));

  // WebLLM 0.2.89 lee tensor-cache.json (antes se llamaba ndarray-cache.json).
  const indice = await bajar(remoto + 'tensor-cache.json', join(carpeta, 'tensor-cache.json'));
  total += indice.bytes;
  const tensores = JSON.parse(await readFile(join(carpeta, 'tensor-cache.json'), 'utf8'));
  const partes = new Map();
  for (const r of tensores.records ?? []) partes.set(r.dataPath, r);
  if (!partes.size) throw new Error('tensor-cache.json sin partes');

  const tokenizer = {};
  const archivosTokenizer = chat.tokenizer_files ?? ['tokenizer.json'];
  const tareas = [
    ...archivosTokenizer.map((a) => async () => {
      const r = await bajar(remoto + a, join(carpeta, a));
      tokenizer[a] = r.sri;
      return r.bytes;
    }),
    // Cada parte de los pesos trae su tamaño y su suma md5 en tensor-cache.json.
    ...[...partes].map(([a, info]) => async () => {
      const nbytes = typeof info.nbytes === 'number' ? info.nbytes : undefined;
      const md5 = typeof info.md5sum === 'string' ? info.md5sum : undefined;
      const r = await bajar(remoto + a, join(carpeta, a), nbytes, md5);
      return r.bytes;
    }),
  ];
  for (const b of await enParalelo(tareas, A_LA_VEZ)) total += b;

  const rutaBiblioteca = `bibliotecas/${MODELO.biblioteca.version}/${MODELO.biblioteca.archivo}`;
  const biblioteca = await bajar(MODELO.biblioteca.url, join(raiz, rutaBiblioteca));
  const cabecera = (await readFile(join(raiz, rutaBiblioteca))).subarray(0, 4);
  if (!cabecera.equals(Buffer.from([0, 0x61, 0x73, 0x6d])))
    throw new Error('la biblioteca no es WebAssembly');
  total += biblioteca.bytes;

  const manifiesto = {
    version: 1,
    modelo: MODELO.id,
    revision: MODELO.revision,
    base,
    biblioteca: rutaBiblioteca,
    bytes: total,
    licencia: MODELO.licencia,
    vramMB: MODELO.vramMB,
    contexto: MODELO.contexto,
    integridad: { config: config.sri, biblioteca: biblioteca.sri, tokenizer },
  };
  // El manifiesto va último: si no está, la app sabe que no hay modelo.
  await writeFile(join(raiz, 'ia.json'), JSON.stringify(manifiesto, null, 2));
  return manifiesto;
}

async function main() {
  const raiz = process.argv[2];
  if (!raiz) {
    console.error('Uso: node ia-local/bajar-modelo.mjs <carpeta-destino>');
    process.exit(2);
  }
  await mkdir(raiz, { recursive: true });
  try {
    const m = await bajarModelo(raiz);
    console.log(`IA del celular lista: ${m.modelo} (${(m.bytes / 1024 / 1024).toFixed(0)} MB).`);
  } catch (e) {
    console.warn(
      `No se pudo bajar la IA del celular (${e.message}). La app ordena por palabras clave.`,
    );
    await rm(join(raiz, 'modelos'), { recursive: true, force: true });
    await rm(join(raiz, 'bibliotecas'), { recursive: true, force: true });
    await rm(join(raiz, 'ia.json'), { force: true });
    if (process.env.IA_ESTRICTO === '1') process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
