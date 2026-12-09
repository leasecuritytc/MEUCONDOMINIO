import type { MediaArea } from '@s3c/contracts';

/**
 * Imagens e vídeo ilustrativos (desenhos vetoriais próprios em public/ilustracoes, sem pessoas e sem fotos de terceiros).
 * Aparecem só enquanto o condomínio não tem fotos e vídeos reais, sempre com o selo "Imagem ilustrativa".
 */
export interface Picture {
  src: string;
  thumb?: string;
  alt: string;
  title: string;
  area?: MediaArea;
  illustrative: boolean;
}

const base = '/ilustracoes';
const pic = (name: string, title: string, alt: string, area?: MediaArea): Picture => ({
  src: `${base}/${name}.webp`,
  thumb: `${base}/${name}-640.webp`,
  title,
  alt,
  area,
  illustrative: true,
});

export const ILLUSTRATIVE_COVER = pic('condominio-fachada', 'Fachada', 'Ilustração de três torres residenciais com portaria, cancela e jardim ao entardecer dourado', 'facade');
export const ILLUSTRATIVE_COVER_NIGHT = pic('condominio-noite', 'Fachada à noite', 'Ilustração de torres residenciais à noite, com janelas acesas e portaria iluminada', 'facade');

export const ILLUSTRATIVE_AREAS: Picture[] = [
  pic('area-piscina', 'Piscina', 'Ilustração de piscina com deck de madeira, guarda-sóis e coqueiros', 'pool'),
  pic('area-salao-de-festas', 'Salão de festas', 'Ilustração de salão de festas com mesa posta, luminárias pendentes e janela panorâmica', 'party_hall'),
  pic('area-playground', 'Playground', 'Ilustração de playground com escorregador, balanço e piso emborrachado', 'playground'),
  pic('area-academia', 'Academia', 'Ilustração de academia com esteiras, banco e janela para a cidade', 'gym'),
  pic('area-jardim', 'Jardim', 'Ilustração de jardim com caminho, pérgola, banco e canteiros floridos', 'garden'),
  pic('area-portaria', 'Portaria', 'Ilustração de portaria à noite com guarita, câmera, interfone e cancela', 'gatehouse'),
];

export const ILLUSTRATIVE_VIDEO = {
  title: 'Um dia no condomínio',
  description: 'Vídeo ilustrativo, sem som, de 10 segundos: a fachada do condomínio passa do fim de tarde para a noite e as janelas se acendem.',
  poster: `${base}/condominio-ilustrativo-capa.webp`,
  sources: [
    { src: `${base}/condominio-ilustrativo.webm`, type: 'video/webm' },
    { src: `${base}/condominio-ilustrativo.mp4`, type: 'video/mp4' },
  ],
  illustrative: true,
};
