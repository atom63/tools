import { contourTool } from './contour'
import { letteringTool } from './lettering'
import { micrographicsTool } from './micrographics'
import { dataChartTool } from './data-chart'
import { glyphFillTool } from './glyph-fill'
import { imageStretchTool } from './image-stretch'
import { mergedOutlineTool } from './merged-outline'
import { typeVoidTool } from './type-void'
import { patternGroundTool } from './pattern-ground'
import { photoGlyphTool } from './photo-glyph'
import { photoPrintTool } from './photo-print'
import { photoTilesTool } from './photo-tiles'
import { photoSliceTool } from './photo-slice'
import { cardTool } from './pieces/cardTool'
import { constructTool } from './pieces/constructTool'
import { glassTool } from './pieces/glassTool'
import { drawingTool } from './pieces/drawingTool'
import { objectTool } from './pieces/objectTool'
import { sheetTool } from './pieces/sheetTool'
import { stickerTool } from './pieces/stickerTool'
import { tapeTool } from './pieces/tapeTool'
import { regionPatternTool } from './region-pattern'
import { signWallTool } from './sign-wall'
import { subjectMaskTool } from './subject-mask'
import { typeConeTool } from './type-cone'
import { typeFlakeTool } from './type-flake'
import { typeRingsTool } from './type-rings'
import { withGradientMap } from './gradient-map'
import { withTypeLayout } from './layout/layer'
import type { ToolDefinition } from './types'

/**
 * The tools carry the Gradient map (渐变映射) and Type Layout (版式) layers, both off by default.
 * The map sits inside the layout, so it maps the art and never the layout's text.
 * Photo Print came after a page could set its own type, so it has no Type Layout.
 * Tape, stickers, sheets, cards, glass, construction lines and objects lie on a page as they are, so they carry neither layer; Type Rings,
 * Type Cone, Type Flake, Pattern Ground, Merged Outline and Type Void are drawn in the palette's own colours, so they need none; so is
 * a Data Chart.
 */
export const tools: ToolDefinition[] = [glyphFillTool, subjectMaskTool, imageStretchTool, photoGlyphTool, photoSliceTool, contourTool, signWallTool, regionPatternTool, micrographicsTool].map((tool) => withTypeLayout(withGradientMap(tool))).concat(withGradientMap(photoPrintTool), tapeTool, stickerTool, sheetTool, objectTool, typeRingsTool, typeConeTool, typeFlakeTool, cardTool, dataChartTool, glassTool, photoTilesTool, constructTool, patternGroundTool, drawingTool, mergedOutlineTool, letteringTool, typeVoidTool)

export function findTool(toolId: string) {
  return tools.find((tool) => tool.id === toolId)
}
