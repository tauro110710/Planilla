import React, { useState } from 'react';
import { BookOpen, X, CheckCircle2, AlertTriangle } from 'lucide-react';

type ModuleKey = 'editor' | 'inventory' | 'ledger' | 'history' | 'monthly' | 'settings';

const guides: Record<ModuleKey, {title:string; intro:string; steps:string[]; warning?:string}> = {
 editor: {
  title:'Planilla Oficial · Instrucciones de uso',
  intro:'Utilice esta pantalla para preparar, revisar, guardar y exportar el control de entradas y salidas de inventario conforme al Art. 177.',
  steps:[
   'Antes de comenzar, configure la razón social y el RIF en Configuración. Verifique también el período Desde/Hasta de la planilla.',
   'Agregue una fila por cada artículo. Escriba el código y la descripción o seleccione un producto existente del inventario.',
   'Complete la existencia inicial y registre entradas, salidas, autoconsumo, retiros e inventario final según los documentos y movimientos reales del período.',
   'Seleccione Precio de Costo o CPP para definir el costo que se utilizará en los cálculos. CPP corresponde al costo promedio ponderado calculado por el sistema.',
   'Revise cantidades, costos unitarios, totales y los datos del encabezado antes de guardar o exportar.',
   'Pulse Guardar para conservar el período en el historial local. Use Exportar Excel o Exportar PDF para generar los documentos.',
   'Use Limpiar únicamente cuando desee iniciar una planilla en blanco; confirme que ya guardó cualquier información que necesite conservar.'
  ],
  warning:'Los productos cuyo costo USD esté pendiente de conversión a bolívares no pueden incorporarse ni exportarse en la planilla. Resuelva primero la conversión desde Inventario.'
 },
 inventory: {
  title:'Inventario · Instrucciones de uso',
  intro:'Administre el catálogo, las existencias actuales, los costos y el registro de EXISTENCIA INICIAL.',
  steps:[
   'Cree los productos manualmente con Nuevo producto o prepare un archivo Excel/CSV con el catálogo, códigos, descripciones, categorías, precios y existencias siguiendo exactamente el modelo que muestra Importar.',
   'Revise la vista previa de importación y confirme que las columnas, cantidades y precios correspondan a cada producto antes de importar.',
   'Si los costos del archivo están expresados en bolívares, impórtelos normalmente. NO pulse PRECIOS EN USD: esa acción es exclusivamente para archivos cuyos costos estén expresados en dólares.',
   'Si los costos importados están en USD, pulse PRECIOS EN USD. Introduzca para cada producto su tasa BCV Bs/USD y la fecha correspondiente a la compra que originó ese costo. La conversión se calcula individualmente: costo USD × tasa histórica.',
   'Verifique que cada producto convertido muestre su costo en bolívares. El costo original en USD y la tasa aplicada se conservan como referencia histórica.',
   'Seleccione los productos con existencia y sin apertura previa, indique la fecha y registre EXISTENCIA INICIAL. El sistema impide repetir aperturas.',
   'Para compras futuras, registre el costo en bolívares. Si el proveedor factura en USD, convierta el costo usando la tasa aplicable a la fecha de esa compra antes de registrarlo.',
   'Use búsqueda y categoría para localizar artículos. Edite los datos con el botón de edición y elimine únicamente productos sin historial de movimientos ni apertura.'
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
   'Seleccione el mes que desea consultar.',
   'Revise los artículos consolidados de las planillas guardadas que intersectan el mes seleccionado.',
   'Consulte el resumen de cantidades y valores de inventario inicial, entradas, salidas, autoconsumo, retiros e inventario final.',
   'Revise la sección Kardex cronológico para comparar apertura, movimientos y cierre calculado por producto.',
   'Utilice Exportar Excel o Exportar PDF para guardar el reporte del mes seleccionado.'
  ],
  warning:'El reporte utiliza planillas guardadas y movimientos registrados en SQLite. Guarde los períodos correspondientes antes de generar el reporte.'
 },
 settings: {
  title:'Configuración · Instrucciones de uso',
  intro:'Configure los datos de la empresa y ejecute tareas de mantenimiento y protección de la base local.',
  steps:[
   'Introduzca el nombre o razón social y el RIF fiscal de la empresa.',
   'Si los datos ya están escritos en la planilla actual, use Tomar de la planilla actual para copiarlos al formulario.',
   'Pulse Guardar y Aplicar a Planillas. Los datos quedarán disponibles para la planilla actual y las nuevas.',
   'Use la comprobación de integridad SQLite para verificar la consistencia de la base de datos antes de realizar respaldos.',
   'Genere respaldos periódicos y guárdelos en una ubicación segura distinta del equipo.',
   'Consulte el estado de licencia en el panel correspondiente.'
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
