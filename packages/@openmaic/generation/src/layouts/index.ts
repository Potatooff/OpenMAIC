export {
  compileFormula,
  formulaError,
  parseFormula,
  FormulaError,
  MAX_FORMULA_LENGTH,
} from './expr.js';
export { drawFigure, figureProblems, FIGURE_KINDS } from './figures.js';
export type { Figure, LimitFigure, LimitMark, PlotFigure, PlotPoint } from './figures.js';
export { compileLayout, layoutProblems, LAYOUT_NAMES, CANVAS } from './layouts.js';
export type { CompiledSlide, LayoutSpec, Panel, Point, Step } from './layouts.js';
export { SLIDE_THEMES, SLIDE_TEMPLATE_NAMES, isSlideTemplateName, slideTheme } from './theme.js';
export type { SlideTemplateName, SlideTheme } from './theme.js';
export { SLIDE_ICONS, SLIDE_ICON_NAMES, isSlideIconName } from './icons.js';
export type { SlideIconName } from './icons.js';
export { checkLayoutSpec, generateLayoutSlide } from './generate.js';
export type { LayoutSlideOptions } from './generate.js';
export { applySlideTemplate, contrastRatio, courseSlideTemplate } from './apply-template.js';
