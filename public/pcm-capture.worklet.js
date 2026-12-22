/**
 * Capture microphone audio, resample it to 16 kHz and emit 512-sample
 * mono PCM16 frames (1,024 bytes) for Gnani Prisma's realtime STT stream.
 */
class UltronPcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const targetRate = options?.processorOptions?.targetSampleRate || 16000;
    this.step = sampleRate / targetRate;
    this.position = 0;
    this.input = [];
    this.frame = new Int16Array(512);
    this.frameOffset = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;

    for (let index = 0; index < channel.length; index += 1) {
      this.input.push(channel[index]);
    }

    while (this.position + 1 < this.input.length) {
      const leftIndex = Math.floor(this.position);
      const fraction = this.position - leftIndex;
      const left = this.input[leftIndex];
      const right = this.input[leftIndex + 1];
      const sample = left + (right - left) * fraction;
      const clamped = Math.max(-1, Math.min(1, sample));
      this.frame[this.frameOffset] = clamped < 0
        ? clamped * 32768
        : clamped * 32767;
      this.frameOffset += 1;
      this.position += this.step;

      if (this.frameOffset === this.frame.length) {
        const output = this.frame.buffer;
        this.port.postMessage(output, [output]);
        this.frame = new Int16Array(512);
        this.frameOffset = 0;
      }
    }

    // Keep one source sample so interpolation remains continuous when the
    // fractional resampling position crosses an AudioWorklet render quantum.
    const consumed = Math.min(Math.floor(this.position), this.input.length - 1);
    if (consumed > 0) {
      this.input.splice(0, consumed);
      this.position -= consumed;
    }

    return true;
  }
}

registerProcessor("ultron-pcm-capture", UltronPcmCaptureProcessor);
