import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import type { AvatarOption } from '../../../account/models/avatar-option.model';
import { AdminService } from '../../data-access/admin.service';
import { AdminAvatarsPage } from './admin-avatars';

describe('AdminAvatarsPage', () => {
  const defaultAvatar: AvatarOption = {
    _id: 'avatar-1',
    name: 'Exploradora',
    imageUrl: '/uploads/avatar-options/default-1.svg',
    key: 'default-1',
  };
  const customAvatar: AvatarOption = {
    _id: 'avatar-2',
    name: 'Aventurero',
    imageUrl: '/uploads/avatar-options/custom-1.png',
  };
  let listAvatars: ReturnType<typeof vi.fn>;
  let createAvatar: ReturnType<typeof vi.fn>;
  let deleteAvatar: ReturnType<typeof vi.fn>;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(async () => {
    listAvatars = vi.fn().mockReturnValue(of([defaultAvatar, customAvatar]));
    createAvatar = vi.fn().mockReturnValue(
      of({
        _id: 'avatar-3',
        name: 'Navegante',
        imageUrl: '/uploads/avatar-options/custom-2.png',
      }),
    );
    deleteAvatar = vi.fn().mockReturnValue(of(undefined));

    await TestBed.configureTestingModule({
      imports: [AdminAvatarsPage],
      providers: [
        provideRouter([]),
        {
          provide: AdminService,
          useValue: { listAvatars, createAvatar, deleteAvatar },
        },
      ],
    }).compileComponents();
  });

  it('muestra el catálogo y distingue los avatares predeterminados', async () => {
    const fixture = TestBed.createComponent(AdminAvatarsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const page = fixture.componentInstance;
    expect(page.loading()).toBe(false);
    expect(page.avatars()).toHaveLength(2);

    const cards = fixture.nativeElement.querySelectorAll(
      '.admin-avatar-card',
    ) as NodeListOf<HTMLElement>;
    expect(cards).toHaveLength(2);
    expect(cards[0].querySelector('.avatar-default-badge')?.textContent).toContain(
      'Predeterminado',
    );
    expect(cards[0].querySelector('.avatar-delete')).toBeNull();
    expect(cards[1].querySelector('.avatar-delete')).not.toBeNull();
  });

  it('añade un avatar nuevo a la lista', async () => {
    const fixture = TestBed.createComponent(AdminAvatarsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;
    const file = new File(['avatar'], 'navegante.png', { type: 'image/png' });

    page.name.set('Navegante');
    page.selectedFile.set(file);
    fixture.detectChanges();
    expect(page.canCreate()).toBe(true);

    await page.createAvatar();
    fixture.detectChanges();

    expect(createAvatar).toHaveBeenCalledWith('Navegante', file);
    expect(page.avatars().map((avatar) => avatar.name)).toContain('Navegante');
    expect(page.name()).toBe('');
    expect(page.selectedFile()).toBeNull();
    expect(page.notice()).toContain('Navegante');
  });

  it('elimina un avatar personalizado tras confirmar', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = TestBed.createComponent(AdminAvatarsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.componentInstance;

    await page.deleteAvatar(customAvatar);
    fixture.detectChanges();

    expect(confirm).toHaveBeenCalled();
    expect(deleteAvatar).toHaveBeenCalledWith('avatar-2');
    expect(page.avatars().map((avatar) => avatar._id)).not.toContain('avatar-2');
    expect(page.notice()).toContain('Aventurero');
  });

  it('no permite eliminar un avatar predeterminado', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = TestBed.createComponent(AdminAvatarsPage);
    fixture.detectChanges();
    await fixture.whenStable();

    await fixture.componentInstance.deleteAvatar(defaultAvatar);

    expect(confirm).not.toHaveBeenCalled();
    expect(deleteAvatar).not.toHaveBeenCalled();
  });
});
