# Changelog - Aviator Tracker Pro

## [2.0.0] - 2026-01-02

### 🎮 SOPORTE MULTI-JUEGO

#### Agregado
- **Detección Automática de Juego**: Sistema que detecta automáticamente si está en High Flyer (Pragmatic Play) o Aviator (Spribe)
- **Selectores Adaptativos**: Selectores CSS específicos para cada juego
- **Soporte para High Flyer**: Compatibilidad completa con High Flyer de Pragmatic Play
- **Sistema de Cache con TTL**: Cache temporal de 500ms para elementos DOM
- **Query Just-In-Time**: Consulta de elementos justo antes de usarlos para manejar DOM dinámico
- **Sistema de Reintentos**: Reintentos automáticos (hasta 3 intentos) en operaciones críticas
- **Documentación Completa**: 8 archivos de documentación en `high-flyer-analysis/`

#### Optimizado
- **Robustez DOM**: Manejo robusto de regeneración dinámica de elementos
- **Descubrimiento de Inputs**: 
  - High Flyer: Índices fijos (más confiable)
  - Aviator: Heurística basada en valores (mantiene compatibilidad)
- **Sistema de Clics**: Reemplazado clics por coordenadas con selectores CSS directos
- **Logging Mejorado**: Logs más claros indicando el juego activo y estado de operaciones
- **Validación de Elementos**: Verificación con `document.contains()` antes de usar elementos

#### Corregido
- **Selectores Incorrectos**: Actualizados para High Flyer (`input.Ar_Av`, `button.tu_tv.tu_tw`, `.yA_yB`)
- **Referencias Obsoletas**: Eliminadas referencias guardadas que se volvían obsoletas
- **Detección de Historial**: Agregado selector `.yA_yB` para High Flyer
- **Aplicación de Valores**: Mejorado con reintentos y mejor manejo de eventos React
- **Clics en Botones**: Ahora usa selectores directos en lugar de coordenadas

#### Documentación Creada
- `high-flyer-analysis/README.md` - Documentación general del juego
- `high-flyer-analysis/SELECTORS.md` - Comparación de selectores
- `high-flyer-analysis/GAME_MECHANICS.md` - Mecánicas del juego
- `high-flyer-analysis/IMPLEMENTATION_GUIDE.md` - Guía de implementación
- `high-flyer-analysis/DIAGNOSTIC_REPORT.md` - Diagnóstico de problemas
- `high-flyer-analysis/DYNAMIC_DOM.md` - Análisis de DOM dinámico
- `high-flyer-analysis/EXECUTIVE_SUMMARY.md` - Resumen ejecutivo
- `high-flyer-analysis/QUICK_REFERENCE.md` - Referencia rápida

### ⚠️ Breaking Changes
- El sistema de coordenadas para clics ha sido reemplazado por selectores CSS directos
- La estructura de `SELECTORS` ahora es dinámica según el juego detectado

---

## [1.1.0] - 2025-12-31

### Agregado
- **Sistema de Estrategias Profesionales**: 7 estrategias configurables (Martingala, Fibonacci, etc.).
- **Sección Colapsable**: Panel de estrategias con UI profesional en el SidePanel.
- **Tooltips**: Explicaciones detalladas para cada parámetro de estrategia.
- **Feedback de Bloqueo**: Estilo visual mejorado para el Kill-Switch.
- **Estructura de Carpetas**: Carpetas `dev-tools/` y `docs/` para mejor organización.
- **Archivo .gitignore**: Para limpieza de repositorio.

### Optimizado
- **MutationObserver**: Ahora observa el contenedor específico en lugar de todo el body.
- **SidePanel Update**: Eliminado polling (setInterval) de 1s, reemplazado por `storage.onChanged`.
- **Rendimiento de DOM**: Reducción de búsquedas repetitivas de elementos.

### Corregido
- **Issue logic**: Implementado `setupStrategyListeners()` que faltaba.
- **Campo de Inputs**: Ampliados a 90px para visibilidad total.
- **Traducciones**: Eliminado texto residual en inglés.

## [1.0.0] - 2025-12-25
- Versión inicial con tracking básico y estadísticas rápidas.
- Soporte para IndexedDB y Chrome Storage.
- Exportación CSV.
