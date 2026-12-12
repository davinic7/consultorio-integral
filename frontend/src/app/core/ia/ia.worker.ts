/// <reference lib="webworker" />
/**
 * La IA corre en este worker para que la pantalla no se trabe mientras piensa.
 * Todo pasa en el celular: el worker no se conecta a nada más que a /ia/ del
 * propio servidor para bajar el modelo la primera vez (decisiones §33).
 */
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

const manejador = new WebWorkerMLCEngineHandler();
self.onmessage = (evento: MessageEvent) => manejador.onmessage(evento);
