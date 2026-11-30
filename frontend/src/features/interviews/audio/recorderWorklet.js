/**
 * AudioWorklet de capture : exécuté dans le fil audio du navigateur, il reçoit
 * les échantillons du micro par blocs de 128 et les renvoie au fil principal
 * par paquets d'environ 4 096 échantillons, pour limiter le nombre de messages.
 * Le message « flush » vide le paquet en cours avant l'arrêt de l'enregistrement.
 */
const PACKET_SIZE = 4096;

class HublotRecorderProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(PACKET_SIZE);
    this.filled = 0;
    this.port.onmessage = (event) => {
      if (event.data === 'flush') {
        this.send();
        this.port.postMessage({ type: 'flushed' });
      }
    };
  }

  send() {
    if (this.filled === 0) return;
    const samples = this.buffer.slice(0, this.filled);
    this.port.postMessage({ type: 'samples', samples }, [samples.buffer]);
    this.filled = 0;
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      let offset = 0;
      while (offset < channel.length) {
        const count = Math.min(channel.length - offset, PACKET_SIZE - this.filled);
        this.buffer.set(channel.subarray(offset, offset + count), this.filled);
        this.filled += count;
        offset += count;
        if (this.filled === PACKET_SIZE) this.send();
      }
    }
    return true;
  }
}

registerProcessor('hublot-recorder', HublotRecorderProcessor);
