export interface NavigationItem {
  label: string;
  route: string;
  children?: NavigationItem[];
}

export const adminSections: NavigationItem[] = [
  {
    label: 'Gestionar eventos',
    route: '/administracion/eventos',
    children: [
      { label: 'Eventos', route: '/administracion/eventos/lista' },
      { label: 'Grupos', route: '/administracion/eventos/grupos' },
      { label: 'Intereses', route: '/administracion/eventos/intereses' },
      { label: 'Gestión de planes', route: '/administracion/eventos/planes' },
    ],
  },
  {
    label: 'Gestionar viajes',
    route: '/administracion/viajes',
    children: [
      {
        label: 'Viajes',
        route: '/administracion/viajes/gestionar',
        children: [
          { label: 'Gestionar viajes', route: '/administracion/viajes/listado' },
          { label: 'Añadir viaje', route: '/administracion/viajes/anadir' },
          { label: 'Reservas', route: '/administracion/viajes/reservas' },
        ],
      },
      {
        label: 'Categorías',
        route: '/administracion/viajes/categorias',
        children: [
          { label: 'Gestionar categorías', route: '/administracion/viajes/categorias/lista' },
          { label: 'Añadir categoría', route: '/administracion/viajes/categorias/anadir' },
        ],
      },
      {
        label: 'Épocas del año',
        route: '/administracion/viajes/epocas',
        children: [
          { label: 'Gestionar épocas', route: '/administracion/viajes/epocas/lista' },
          { label: 'Añadir época', route: '/administracion/viajes/epocas/anadir' },
        ],
      },
      {
        label: 'Seguros',
        route: '/administracion/viajes/seguros',
        children: [
          { label: 'Gestionar seguros', route: '/administracion/viajes/seguros/lista' },
          { label: 'Añadir seguro', route: '/administracion/viajes/seguros/anadir' },
        ],
      },
    ],
  },
  {
    label: 'Gestionar usuarios',
    route: '/administracion/usuarios',
    children: [
      { label: 'Incidencias de ayuda', route: '/administracion/incidencias' },
      { label: 'Listado', route: '/administracion/usuarios/listado' },
      { label: 'Avatares', route: '/administracion/avatares' },
      { label: 'Denuncias', route: '/administracion/eventos/denuncias' },
    ],
  },
  {
    label: 'Pagos recibidos',
    route: '/administracion/pagos',
    children: [
      { label: 'Pagos de viajes', route: '/administracion/pagos/viajes' },
      { label: 'Pagos de eventos', route: '/administracion/pagos/eventos' },
    ],
  },
];
