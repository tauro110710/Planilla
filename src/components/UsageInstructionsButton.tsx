import React, { useState } from 'react';
import { BookOpen, X, CheckCircle2, AlertTriangle } from 'lucide-react';

type ModuleKey = 'editor' | 'inventory' | 'ledger' | 'history' | 'monthly' | 'settings';

const guides: Record<ModuleKey, {title:string; intro:string; steps:string[]; warning?:string}> = {
 editor: {
  title:'Planilla Oficial · Instrucciones de uso',
  intro:'Utilice esta pantalla para preparar, revisar, guardar y exportar el control de entradas y salidas de inventario conforme al Art. 177.',
  steps:[
   'Antes de comenzar, configure la razón social y el RIF en Configuración. En el encabezado de la planilla indique las fechas DESDE y HASTA del período que está documentando.',
   'Use Movimiento rápido para registrar una operación individual: busque y seleccione el producto, elija COMPRA e indique cantidad. En COMPRA puede dejar los precios opcionales vacíos para conservar el costo actual, introducir directamente el nuevo precio en Bs, o indicar el nuevo precio en USD; al introducir USD aparecen la tasa aplicada y la fecha de compra/aplicación y el sistema calcula el equivalente en Bs. Pulse Autocompletar planilla para registrar la operación.',
   'Movimiento rápido bloquea las salidas mayores al stock disponible y exige registrar la EXISTENCIA INICIAL antes de compras y salidas posteriores. No admite productos con costo USD pendiente.',
   'También puede usar Agregar Fila para introducir artículos manualmente. Complete código y descripción; use las celdas de unidades y costos para existencia inicial, entradas, salidas, autoconsumo, retiros e inventario final.',
   'En Costo en Planilla seleccione Precio de Costo o CPP. CPP es el costo promedio ponderado calculado con la apertura y las entradas registradas.',
   'Cálculo automático recalcula los importes al editar cantidades o costos. Desactívelo solo si necesita revisar o introducir valores manualmente; use la acción de recalcular fila cuando esté disponible.',
   'El filtro de artículos permite localizar filas por código o descripción. Incluir fila TOTALES controla su inclusión en la exportación y Completar 27 filas agrega filas vacías al formato exportado.',
   'Pulse Guardar para conservar el período en el historial local. Exportar Excel genera el archivo de hoja de cálculo y Exportar PDF genera la representación PDF de la planilla.',
   'Limpiar vacía el borrador de trabajo para comenzar otra planilla. Antes de usarlo, guarde el período si necesita conservarlo; para recuperar un documento guardado vaya a Historial.'
  ],
  warning:'Los productos cuyo costo USD esté pendiente de conversión a bolívares no pueden incorporarse ni exportarse en la planilla. Resuelva primero la conversión desde Inventario.'
 },
 inventory: {
  title:'Inventario · Instrucciones de uso',
  intro:'Administre el catálogo, las existencias actuales, los costos y el registro de EXISTENCIA INICIAL.',
  steps:[
   'Para crear una ficha, pulse Nuevo producto, complete Código, Descripción, Categoría y Precio de venta y pulse Guardar producto. El stock y el costo inicial no se cargan en esa ficha: se registran mediante EXISTENCIA INICIAL.',
   'Para importar, pulse Importar. Descargue la plantilla Excel o CSV y respete sus columnas: Codigo, Descripcion, Categoria, Cantidad, Costo y Precio. Codigo, Descripcion, Cantidad, Costo y Precio son obligatorias; Categoria puede quedar vacía.',
   'Antes de seleccionar el archivo, elija la moneda de los costos: Bolívares (Bs) o Dólares (USD). Esta selección se aplica a todos los costos del archivo. Si el costo ya está en Bs, elija Bs y no ejecute conversión USD.',
   'Seleccione el archivo .xlsx o .csv, revise la vista previa y los errores por fila y confirme la importación solo cuando los datos sean correctos. Los códigos que ya existen o se repiten se omiten. La Cantidad admite cero: el artículo se incorpora al catálogo y su apertura inicial queda registrada con 0 unidades, costo unitario y valor total cero.',
   'Al confirmar una importación con costos en Bs, el sistema crea automáticamente una EXISTENCIA INICIAL en SQLite para cada artículo importado, con la cantidad, costo unitario y costo total del archivo; incluye también los artículos con stock cero. No necesita ejecutar después la carga masiva manual para esos productos. Cuando importe costos en USD, el artículo queda pendiente de conversión y su apertura no se registra hasta convertir el costo a Bs.',
   'En la ventana de conversión introduzca para CADA producto su tasa Bs/USD y la fecha de esa tasa correspondiente a la compra. Compruebe el costo resultante y pulse Confirmar conversión a Bs. El cálculo es costo USD × tasa individual; se conserva el costo USD original y su referencia histórica.',
   'No utilice la conversión para costos que ya estaban expresados en bolívares. No vuelva a convertir un artículo ya convertido. La tasa no se presume ni se aplica automáticamente.',
   'Para productos creados individualmente en Nuevo producto, use Carga masiva de EXISTENCIA INICIAL: seleccione los artículos con stock positivo, sin apertura previa y con costo en Bs. Elija Precio de costo o CPP, indique Fecha de apertura y pulse Cargar en sistema como EXISTENCIA INICIAL. La apertura no se puede duplicar. Los artículos importados por archivo ya tienen apertura automática, incluso si su cantidad es cero.',
   'Para compras futuras, use Movimiento rápido en Planilla Oficial. Puede introducir directamente el precio en Bs o el precio en USD con la tasa y fecha aplicada; el sistema conserva el valor original en USD y los datos de conversión y registra el equivalente en Bs.',
   'Use el buscador y el filtro de categoría para localizar artículos. Elija el botón de edición para modificar la ficha; el botón de eliminar solo está habilitado cuando no existe apertura ni historial Kardex.'
  ],
  warning:'El costo en bolívares es el que utiliza el sistema para los cálculos y la planilla del Art. 177. Nunca convierta dos veces un costo que ya esté en Bs.'
 },
 ledger: {
  title:'Kardex Cronológico · Instrucciones de uso',
  intro:'Consulte la tarjeta de cada producto y su historial cronológico de aperturas y movimientos registrados.',
  steps:[
   'Escriba el código, nombre o categoría en el buscador y seleccione el producto de la lista.',
   'Revise la existencia actual, costo actual, CPP y saldo calculado del Kardex.',
   'La línea de Existencia inicial identifica la fecha, cantidad y costo con que se abrió el control del producto.',
   'Consulte cada movimiento por fecha, tipo, entrada, salida, costo unitario y documento o detalle asociado.',
   'Pulse Actualizar para volver a consultar los datos guardados en SQLite después de registrar operaciones en Planilla Oficial.'
  ],
  warning:'Esta pantalla es de consulta. Los movimientos se registran desde Planilla Oficial y no deben alterarse manualmente desde el Kardex.'
 },
 history: {
  title:'Historial de Planillas · Instrucciones de uso',
  intro:'Consulte y recupere períodos guardados localmente para revisarlos, editarlos o volver a exportarlos.',
  steps:[
   'Use los campos Desde y Hasta para filtrar los períodos por fecha. Pulse Limpiar período para quitar el filtro.',
   'Revise empresa, RIF, período, cantidad de artículos e inventario final para identificar el documento correcto.',
   'Pulse Abrir para cargar una planilla guardada en el editor. Los cambios posteriores pueden guardarse nuevamente.',
   'Pulse Nueva Planilla en Blanco para iniciar otro período sin cargar un documento anterior.',
   'El botón de eliminar borra la copia guardada seleccionada. Verifique que sea el período correcto antes de confirmar.'
  ],
  warning:'El historial se conserva en la base de datos SQLite de este equipo. Mantenga respaldos actualizados para proteger sus períodos.'
 },
 monthly: {
  title:'Reporte Mensual · Instrucciones de uso',
  intro:'Genere una vista consolidada del movimiento de inventario y del Kardex correspondiente a un mes.',
  steps:[
   'Seleccione el mes en el campo Mes. El reporte incluye planillas guardadas cuyo período se cruza con el mes elegido y movimientos Kardex fechados dentro del mes.',
   'Revise Documentos encontrados y Artículos consolidados para comprobar el alcance del informe.',
   'En el consolidado principal consulte existencia inicial, entradas, salidas, autoconsumo, retiros, inventario final y sus valores. Use el selector de artículos para mostrar: Con movimientos (solo artículos con operaciones), Con existencia (existencia inicial o final mayor que cero) o Todos los artículos del catálogo, incluidos los que no tuvieron movimiento ni saldo.',
   'Lea las alertas de Reconciliación pendiente: indican productos cuyo inventario final registrado difiere del saldo calculado. El reporte muestra el saldo calculado y requiere revisar los documentos de origen.',
   'Si aparece la alerta Períodos que atraviesan meses, tenga presente que esos documentos se incluyen por solapamiento y que sus movimientos no se prorratean por día.',
   'En Kardex cronológico consulte apertura mensual, entradas, ventas/salidas, autoconsumo, retiros, ajustes y cierre calculado. El cierre de un mes pasa como apertura del siguiente: al consultar el mes siguiente, el saldo final anterior se toma como existencia inicial, con su costo, siempre que exista un cierre documentado para el mes previo.',
   'Pulse Exportar Excel para generar un libro con las hojas Consolidado mensual y Kardex mensual. Pulse Exportar PDF para generar el reporte y, cuando existan movimientos Kardex, una página adicional con el resumen cronológico. Tanto Excel como PDF respetan el filtro de artículos activo en pantalla; seleccione el filtro antes de exportar.'
  ],
  warning:'El reporte utiliza planillas guardadas y movimientos registrados en SQLite. Guarde los períodos correspondientes antes de generar el reporte.'
 },
 settings: {
  title:'Configuración · Instrucciones de uso',
  intro:'Configure los datos de la empresa y ejecute tareas de mantenimiento y protección de la base local.',
  steps:[
   'Introduzca el Nombre o Razón Social y el RIF Fiscal. Escriba el RIF en el formato fiscal correspondiente.',
   'Si la planilla actual ya tiene empresa o RIF, pulse Tomar de la planilla actual para copiar esos datos al formulario.',
   'Pulse Guardar y Aplicar a Planillas. Los datos se guardan localmente y se aplican a la planilla actual y a las nuevas.',
   'En Integridad de la base de datos pulse Verificar integridad SQLite y revise el resultado y la fecha de comprobación. Si informa errores, no ignore la advertencia.',
   'En Respaldo de datos locales pulse Descargar copia SQLite. En el diálogo de guardado elija una ubicación segura, preferiblemente externa al equipo. El archivo contiene planillas, inventario y configuración; mantenga copias periódicas.',
   'Consulte el panel de licencia para verificar el estado local de la licencia o período de prueba.',
   'Cerrar sesión termina la sesión de usuario sin borrar la base de datos. Reset de Fábrica abre una confirmación con casilla obligatoria y botón Confirmar y borrar todo. Elimina usuarios, sesiones, planillas, historial, inventario, Kardex y preferencias; conserva licencia y archivos del programa. Úselo solo después de descargar y verificar un respaldo.'
  ],
  warning:'Reset de Fábrica elimina los datos operativos y de acceso locales. Utilícelo únicamente si realmente desea reiniciar la aplicación y después de verificar sus respaldos.'
 }
};

export const UsageInstructionsButton:React.FC<{activeView:ModuleKey}> = ({activeView}) => {
 const [open,setOpen]=useState(false);
 const guide=guides[activeView];
 return <>
  <div className="flex justify-end">
   <button type="button" onClick={()=>setOpen(true)} className="inline-flex items-center gap-2 rounded-md border border-sky-300 bg-white px-3 py-2 text-xs font-semibold text-sky-900 shadow-sm hover:bg-sky-50 focus-visible:outline-2 focus-visible:outline-sky-600" aria-haspopup="dialog">
    <BookOpen className="h-4 w-4"/> Instrucciones de uso
   </button>
  </div>
  {open&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 sm:p-6" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false);}}>
   <section role="dialog" aria-modal="true" aria-labelledby="usage-instructions-title" className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
    <header className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-4 sm:px-6">
     <div className="flex items-center gap-3"><span className="rounded-lg bg-sky-100 p-2 text-sky-800"><BookOpen className="h-5 w-5"/></span><div><h2 id="usage-instructions-title" className="text-base font-bold text-slate-950">{guide.title}</h2><p className="mt-1 text-xs text-slate-600">{guide.intro}</p></div></div>
     <button type="button" onClick={()=>setOpen(false)} aria-label="Cerrar instrucciones" className="rounded-md p-2 text-slate-500 hover:bg-slate-200 hover:text-slate-900"><X className="h-5 w-5"/></button>
    </header>
    <div className="overflow-y-auto px-4 py-5 sm:px-6">
     <ol className="space-y-4">{guide.steps.map((step,index)=><li key={index} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#12304a] text-xs font-bold text-white">{index+1}</span><p className="pt-0.5 text-sm leading-6 text-slate-700">{step}</p></li>)}</ol>
     {guide.warning&&<div className="mt-5 flex gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0"/><p className="text-xs leading-5">{guide.warning}</p></div>}
     <div className="mt-5 flex items-center gap-2 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4"/> Los datos y operaciones se guardan localmente en SQLite.</div>
    </div>
    <footer className="flex justify-end border-t border-slate-200 px-4 py-3 sm:px-6"><button type="button" onClick={()=>setOpen(false)} className="rounded-md bg-[#12304a] px-5 py-2 text-xs font-semibold text-white hover:bg-[#0d2438]">Entendido</button></footer>
   </section>
  </div>}
 </>;
};
