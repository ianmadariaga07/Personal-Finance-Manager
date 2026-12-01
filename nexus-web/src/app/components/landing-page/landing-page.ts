import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-landing-page',
  imports: [RouterLink],
  templateUrl: './landing-page.html',
  styleUrl: './landing-page.css',
})
export class LandingPage implements AfterViewInit, OnDestroy {
  @ViewChild('meshCanvas') meshCanvas!: ElementRef<HTMLCanvasElement>;

  registerNoticeOpen = signal(false);

  openRegisterNotice() {
    this.registerNoticeOpen.set(true);
  }

  closeRegisterNotice() {
    this.registerNoticeOpen.set(false);
  }

  private ctx!: CanvasRenderingContext2D;
  private animationFrameId = 0;
  private time = 0;
  private scrollY = 0;

  @HostListener('window:scroll')
  onWindowScroll() {
    this.scrollY = window.scrollY;
  }

  @HostListener('window:resize')
  onWindowResize() {
    this.resizeCanvas();
  }

  ngAfterViewInit() {
    const canvas = this.meshCanvas.nativeElement;
    const context = canvas.getContext('2d');
    if (!context) return;

    this.ctx = context;
    this.resizeCanvas();
    this.animate();
  }

  ngOnDestroy() {
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
    }
  }

  private resizeCanvas() {
    const canvas = this.meshCanvas.nativeElement;
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  private animate = () => {
    this.time += 0.025;
    this.drawMesh();
    this.animationFrameId = requestAnimationFrame(this.animate);
  };

  private drawMesh() {
    const canvas = this.meshCanvas.nativeElement;
    const width = canvas.width;
    const height = canvas.height;

    this.ctx.clearRect(0, 0, width, height);

    const cols = 48;
    const rows = 34;
    const spacing = 75;
    const fov = 320;
    const cameraHeight = 230;

    // Desplazamiento vinculado al scroll de la página
    const scrollOffset = this.scrollY * 0.2;
    const horizonY = height * 0.36 - this.scrollY * 0.05;

    const project = (col: number, row: number) => {
      const x = (col - cols / 2) * spacing;
      // Al empezar con z negativo (-220), las filas frontales crecen y cubren todo el borde inferior
      const z = row * spacing - 220;

      // Ondas 3D orgánicas combinadas con el movimiento del scroll
      const wave1 = Math.sin(col * 0.26 + this.time) * 28;
      const wave2 = Math.cos(row * 0.28 - this.time * 0.8 + scrollOffset * 0.02) * 26;
      const y = wave1 + wave2 + cameraHeight;

      const scale = fov / Math.max(20, fov + z);
      const screenX = width / 2 + x * scale;
      const screenY = horizonY + y * scale;

      return { x: screenX, y: screenY, z };
    };

    // Dibujar líneas horizontales (transversales)
    for (let r = 0; r < rows; r++) {
      this.ctx.beginPath();
      const alpha = Math.max(0.04, (1 - r / rows) * 0.45);
      this.ctx.strokeStyle = `rgba(34, 211, 238, ${alpha})`;
      this.ctx.lineWidth = 1.1;

      for (let c = 0; c < cols; c++) {
        const pt = project(c, r);
        if (c === 0) {
          this.ctx.moveTo(pt.x, pt.y);
        } else {
          this.ctx.lineTo(pt.x, pt.y);
        }
      }
      this.ctx.stroke();
    }

    // Dibujar líneas longitudinales (profundidad)
    for (let c = 0; c < cols; c++) {
      this.ctx.beginPath();
      const edgeFade = 1 - Math.abs(c - cols / 2) / (cols / 2);
      const alpha = Math.max(0.04, edgeFade * 0.35);
      this.ctx.strokeStyle = `rgba(34, 211, 238, ${alpha})`;
      this.ctx.lineWidth = 1.1;

      for (let r = 0; r < rows; r++) {
        const pt = project(c, r);
        if (r === 0) {
          this.ctx.moveTo(pt.x, pt.y);
        } else {
          this.ctx.lineTo(pt.x, pt.y);
        }
      }
      this.ctx.stroke();
    }
  }
}