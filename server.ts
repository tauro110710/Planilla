import express from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from './src/server/auth-routes.js';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '25mb' }));
app.use(cookieParser());
app.use('/api/auth', authRoutes);
app.use('/api/licensing', authRoutes);

const getAiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en el entorno del servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
};

const tripleColumnSchema = {
  type: Type.OBJECT,
  properties: {
    unid: { type: Type.NUMBER, nullable: true, description: 'Cantidad en unidades (UNID.). Null si la celda está vacía.' },
    costoUnit: { type: Type.NUMBER, nullable: true, description: 'Costo unitario (COSTO UNIT.). Null si la celda está vacía.' },
    costoTotal: { type: Type.NUMBER, nullable: true, description: 'Costo total (COSTO TOTAL). Null si la celda está vacía.' },
  },
  required: ['unid', 'costoUnit', 'costoTotal'],
};

const planillaExtractionSchema = {
  type: Type.OBJECT,
  properties: {
    empresa: {
      type: Type.STRING,
      description: 'Nombre o razón social de la empresa escrito después de EMPRESA:',
    },
    rif: {
      type: Type.STRING,
      description: 'Registro de Información Fiscal escrito después de RIF: (ej. J-50839683-9)',
    },
    periodoDesde: {
      type: Type.STRING,
      description: 'Fecha de inicio después de PERIODO DESDE:, cadena vacía si está en blanco.',
    },
    periodoHasta: {
      type: Type.STRING,
      description: 'Fecha de fin después de HASTA:, cadena vacía si está en blanco.',
    },
    rows: {
      type: Type.ARRAY,
      description: 'Todas las filas de artículos visibles en la planilla en orden de arriba hacia abajo.',
      items: {
        type: Type.OBJECT,
        properties: {
          codigo: { type: Type.STRING, description: 'Código del artículo en la columna CODIGO, cadena vacía si está en blanco.' },
          descripcion: { type: Type.STRING, description: 'Descripción o nombre del producto en la columna DESCRIPCION.' },
          existenciaInicial: tripleColumnSchema,
          entradas: tripleColumnSchema,
          salidas: tripleColumnSchema,
          autoconsumo: tripleColumnSchema,
          retiros: {
            type: Type.OBJECT,
            properties: {
              unid: { type: Type.NUMBER, nullable: true, description: 'Unidades en RETIROS -> UNID.' },
              total: { type: Type.NUMBER, nullable: true, description: 'Monto total en RETIROS -> TOTAL.' },
            },
            required: ['unid', 'total'],
          },
          inventarioFinal: tripleColumnSchema,
        },
        required: [
          'codigo',
          'descripcion',
          'existenciaInicial',
          'entradas',
          'salidas',
          'autoconsumo',
          'retiros',
          'inventarioFinal',
        ],
      },
    },
  },
  required: ['empresa', 'rif', 'periodoDesde', 'periodoHasta', 'rows'],
};

const EXTRACTION_PROMPT = `Analiza esta imagen de una planilla oficial venezolana del SENIAT: "CONTROL DE ENTRADAS Y SALIDAS DE INVENTARIOS - 177 REGLAMENTO DE LA LEY DE ISLR".

Instrucciones estrictas de lectura:
1. La imagen puede estar rotada (90°, 180° o 270°). Oriéntala mentalmente para leer el encabezado en la parte superior y las filas en orden descendente.
2. Extrae exactamente el encabezado: EMPRESA, RIF, PERIODO DESDE y HASTA (si están vacíos, devuelve "").
3. Extrae TODAS las filas que tengan descripción o datos numéricos. No omitas filas.
4. Respeta las columnas oficiales en este orden exacto:
   - CODIGO
   - DESCRIPCION
   - EXISTENCIA INICIAL (UNID., COSTO UNIT., COSTO TOTAL)
   - ENTRADAS (Compras) (UNID., COSTO UNIT., COSTO TOTAL)
   - SALIDAS (Ventas) (UNID., COSTO UNIT., COSTO TOTAL)
   - AUTOCONSUMO (UNID., COSTO UNIT., COSTO TOTAL)
   - RETIROS (UNID., TOTAL)
   - INVENTARIO FINAL (UNID., COSTO UNIT., COSTO TOTAL)
5. Reglas numéricas para Venezuela:
   - En planillas venezolanas manuscritas o impresas, el punto "." suele usarse como separador de miles (ej. "3.000" = 3000, "36.000" = 36000, "23.625" = 23625) y la coma "," como separador decimal (ej. "3.621,82" = 3621.82, "20.701,55" = 20701.55).
   - Verifica siempre la coherencia matemática: UNID * COSTO UNIT ≈ COSTO TOTAL para confirmar dónde va el separador decimal o de miles.
   - Si una celda está completamente vacía o en blanco, devuelve null para ese campo numérico.
6. Transcribe las descripciones manuscritas con la mayor fidelidad ortográfica posible (productos automotrices, ferretería, lubricantes, repuestos, etc.).`;

app.post('/api/extract-planilla', async (req, res) => {
  try {
    const { imageBase64, mimeType, useSampleImage } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      useSampleImage?: boolean;
    };

    let base64Data = '';
    let resolvedMimeType = mimeType || 'image/jpeg';

    if (useSampleImage) {
      const samplePath = path.resolve(
        process.cwd(),
        'public/assets/aistudio/IMG-20261123-WA0016_2a4f5433.jpg'
      );
      if (!fs.existsSync(samplePath)) {
        res.status(404).json({ error: 'No se encontró la imagen de muestra en el servidor.' });
        return;
      }
      base64Data = fs.readFileSync(samplePath).toString('base64');
      resolvedMimeType = 'image/jpeg';
    } else if (imageBase64) {
      const cleaned = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
      if (!cleaned) {
        res.status(400).json({ error: 'La imagen enviada está vacía o tiene un formato inválido.' });
        return;
      }
      base64Data = cleaned;
    } else {
      res.status(400).json({ error: 'Debe adjuntar una imagen de la planilla para extraer los datos.' });
      return;
    }

    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: resolvedMimeType,
              data: base64Data,
            },
          },
          {
            text: EXTRACTION_PROMPT,
          },
        ],
      },
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.MEDIUM,
        },
        responseMimeType: 'application/json',
        responseSchema: planillaExtractionSchema,
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      res.status(502).json({ error: 'El servicio de análisis no devolvió contenido.' });
      return;
    }

    const parsed = JSON.parse(rawText);
    res.json(parsed);
  } catch (err: unknown) {
    console.error('Error en /api/extract-planilla:', err);
    const message =
      err instanceof Error ? err.message : 'Error interno al procesar la imagen de la planilla.';
    res.status(500).json({ error: message });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Planilla 177 SENIAT server listening on http://localhost:${PORT}`);
  });
}

startServer();
