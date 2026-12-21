export type Background = 'off' | 'blur' | 'image';

export class Portrait {
  private mask = document.createElement('canvas');
  private small = document.createElement('canvas');
  private frame = document.createElement('canvas');
  private pixels?: ImageData;
  private last = -Infinity;
  private valid = false;
  constructor(private output: HTMLCanvasElement) {}
  draw(video: HTMLVideoElement, model: any, now: number, image: HTMLImageElement | null) {
    const width = Math.min(video.videoWidth,1280), height = Math.round(width * video.videoHeight / video.videoWidth);
    if (this.output.width!==width || this.output.height!==height) {
      for (const item of [this.output,this.frame]) {item.width=width;item.height=height;}
      this.small.width=384; this.small.height=Math.round(384*height/width);
      this.valid = false;
    }
    const ctx=this.output.getContext('2d')!;
    const fg=this.frame.getContext('2d')!;
    const down=this.small.getContext('2d')!;
    down.drawImage(video,0,0,this.small.width,this.small.height);
    if(!this.valid || now-this.last>68) {
      this.last=now;
      const result=model.segmentForVideo(this.small,now);
      try {
        const mask=result.confidenceMasks?.[0];
        if (!mask) throw new Error('Missing foreground mask');
        const mw=mask.width,mh=mask.height;
        if (!this.pixels || this.mask.width!==mw || this.mask.height!==mh) {
          this.mask.width=mw; this.mask.height=mh;
          this.pixels=new ImageData(mw,mh);
        }
        const values=mask.getAsFloat32Array();
        for(let i=0;i<values.length;i++) {
          const a=Math.max(0,Math.min(1,(values[i]-.18)/.64));
          this.pixels.data[i*4+3]=a*a*(3-2*a)*255;
        }
        this.mask.getContext('2d')!.putImageData(this.pixels,0,0);
        this.valid=true;
      } finally { result.close(); }
    }
    fg.globalCompositeOperation='copy'; fg.drawImage(video,0,0,width,height);
    fg.globalCompositeOperation='destination-in'; fg.drawImage(this.mask,0,0,width,height);
    if(image){
      const k=Math.max(width/image.naturalWidth,height/image.naturalHeight);
      const w=image.naturalWidth*k,h=image.naturalHeight*k;
      ctx.drawImage(image,(width-w)/2,(height-h)/2,w,h);
    } else {
      ctx.filter='blur(15px)';ctx.drawImage(this.small,-34,-34,width+68,height+68);ctx.filter='none';
    }
    ctx.drawImage(this.frame,0,0);
  }
}
