// Pass microphone frames to the page only while a conversation is active.
class RurikFrames extends AudioWorkletProcessor {
  constructor() {
    super();
    this.block = new Float32Array(Math.round(sampleRate * 0.032));
    this.at = 0;
  }
  process(inputs) {
    const input=inputs[0]?.[0];
    if (input) for (let i=0;i<input.length;i++) {
      this.block[this.at++]=input[i];
      if(this.at===this.block.length){
        this.port.postMessage(this.block);
        this.at=0;
      }
    }
    return true;
  }
}
registerProcessor("rurik-frames", RurikFrames);
