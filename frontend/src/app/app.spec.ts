import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app';
import { environment } from '../environments/environment';

describe('AppComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  it('monta el router y el toast global', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    await fixture.whenStable();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('router-outlet')).not.toBeNull();
    expect(html.querySelector('app-toast')).not.toBeNull();
  });

  it('despierta al backend al arrancar (GET / del servidor de la API)', () => {
    TestBed.createComponent(AppComponent);
    const backend = TestBed.inject(HttpTestingController);
    backend.expectOne(new URL('/', environment.apiUrl).href).flush({ status: 'online' });
    backend.verify();
  });
});
