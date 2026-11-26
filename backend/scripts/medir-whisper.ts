/**
 * Mide el servicio de transcripción con una grabación de prueba, igual que lo usa
 * la API: tramos de hasta 28 s, uno por vez, con lo dicho antes como contexto.
 * Guía: docs/dictado-whisper.md.
 *
 *   npx tsx scripts/medir-whisper.ts prueba.wav http://127.0.0.1:8080
 *
 * La grabación tiene que ser WAV PCM 16 bits, mono, 16 kHz:
 *   ffmpeg -i grabacion.m4a -ar 16000 -ac 1 -c:a pcm_s16le prueba.wav
 *
 * Usar una grabación inventada (por ejemplo, leer en voz alta una evolución de
 * ejemplo), nunca la de un paciente: el texto se muestra en la consola.
 */
import { readFileSync } from 'node:fs';
import { MotorWhisperServidor } from '../src/dictado/motor.js';
import { armarWav, FRECUENCIA, leerWav, partir } from '../src/dictado/wav.js';

const [archivo, url = 'http://127.0.0.1:8080'] = process.argv.slice(2);
if (!archivo) {
  console.error('Uso: npx tsx scripts/medir-whisper.ts prueba.wav [url]');
  process.exit(1);
}

const muestras = leerWav(readFileSync(archivo));
const partes = partir(muestras);
const motor = new MotorWhisperServidor(url, undefined, 600_000);
const duracion = muestras.length / FRECUENCIA;
console.log(
  `Audio: ${duracion.toFixed(1)} s en ${partes.length} tramo(s). Servicio: ${url}\n`,
);

let texto = '';
let total = 0;
for (const [i, parte] of partes.entries()) {
  const inicio = performance.now();
  const r = await motor.transcribir(armarWav(parte), {
    prompt: texto.slice(-200),
  });
  const ms = performance.now() - inicio;
  total += ms;
  const seg = parte.length / FRECUENCIA;
  console.log(
    `Tramo ${i + 1}: ${seg.toFixed(1)} s de audio en ${(ms / 1000).toFixed(1)} s ` +
      `(${(ms / 1000 / seg).toFixed(2)} s por segundo de audio)` +
      (r.dudosas.length ? ` · dudosas: ${r.dudosas.join(', ')}` : ''),
  );
  texto = texto ? `${texto} ${r.texto}` : r.texto;
}
console.log(
  `\nTotal: ${duracion.toFixed(1)} s de audio en ${(total / 1000).toFixed(1)} s ` +
    `(${(total / 1000 / duracion).toFixed(2)} s por segundo de audio).`,
);
console.log(`\nTexto:\n${texto}`);
