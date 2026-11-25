import type { Exporter } from "../../../shared/model";
import type { AnalysisResult } from "../model/types";
import { calculatePilotMass } from "../model/stabilityMass";

export interface AnalysisResultExportInput {
  designName: string;
  results: readonly AnalysisResult[];
  selectedResultIds: readonly string[];
}

export interface AnalysisResultExportFile {
  fileName: string;
  mimeType: string;
  content: string;
}

export interface DesignSummaryInput {
  name: string;
  analysisCases: readonly { id: string; name: string; status: string }[];
  analysisResults: readonly AnalysisResult[];
}

export const analysisResultExporter: Exporter<AnalysisResultExportInput, AnalysisResultExportFile> & {
  exportJson: (input: AnalysisResultExportInput) => Promise<AnalysisResultExportFile>;
} = {
  export: async (input) => ({
    fileName: `${fileStem(input.designName)}-analysis-results.csv`,
    mimeType: "text/csv;charset=utf-8",
    content: createAnalysisCsv(selectResults(input)),
  }),
  exportJson: async (input) => ({
    fileName: `${fileStem(input.designName)}-analysis-results.json`,
    mimeType: "application/json;charset=utf-8",
    content: JSON.stringify(selectResults(input), null, 2),
  }),
};

function createAnalysisCsv(results: readonly AnalysisResult[]) {
  const polarRows = results.flatMap((result) => result.rows.map((row) => [
      row.caseId,
      result.id,
      row.status,
      formatAnalysisNumber(row.alpha, 1),
      formatAnalysisNumber(row.cl, 4),
      formatAnalysisNumber(row.cd, 6),
      formatAnalysisNumber(row.cm, 4),
      formatAnalysisNumber(row.ld, 2),
    ].map(escapeCsv).join(",")));
  const spanRows = results.flatMap((result) => result.rows.flatMap((row) => row.spanwise?.samples.map((sample) => [
    result.id, row.caseId, formatAnalysisNumber(row.alpha, 1), sample.position,
    sample.values.stationWidth, sample.values.chord, sample.values.circulation, sample.values.localLiftCoefficient,
    sample.values.liftPerLength, sample.values.inducedDragPerLength, sample.values.profileDragPerLength, sample.values.dragPerLength,
    sample.values.pitchingMomentPerLength, sample.values.torqueAboutElasticAxisPerLength,
  ].map(String).map(escapeCsv).join(",")) ?? []));
  const polarSection = `\uFEFFcase_id,result_id,status,alpha_deg,cl,cd,cm,ld\r\n${polarRows.join("\r\n")}${polarRows.length ? "\r\n" : ""}`;
  const spanSection = spanRows.length ? `\r\n[spanwise]\r\nresult_id,case_id,alpha_deg,y_m,width_m,chord_m,circulation_m2_per_s,local_cl,lift_N_per_m,induced_drag_N_per_m,profile_drag_N_per_m,drag_N_per_m,pitching_moment_Nm_per_m,elastic_axis_torque_Nm_per_m\r\n${spanRows.join("\r\n")}\r\n` : "";
  const wholeRows = results.flatMap((result) => result.caseSnapshot?.scope === "aircraft" ? result.rows.map((row) => [
    result.id, row.caseId, row.alpha, row.cy, row.cr, row.cn, row.cdi,
  ].map(String).map(escapeCsv).join(",")) : []);
  const contributionRows = results.flatMap((result) => result.caseSnapshot?.scope === "aircraft" ? result.rows.flatMap((row) => row.surfaceLoads?.map((load) => [
    result.id, row.caseId, row.alpha, load.surfaceId, load.cl, load.cy, load.cm, load.cr, load.cn,
  ].map(String).map(escapeCsv).join(",")) ?? []) : []);
  const wholeSection = wholeRows.length ? `\r\n[whole_aircraft_inviscid]\r\nresult_id,case_id,alpha_deg,cy,cr,cn,cdi\r\n${wholeRows.join("\r\n")}\r\n` : "";
  const contributionSection = contributionRows.length ? `\r\n[surface_contributions]\r\nresult_id,case_id,alpha_deg,surface_id,cl,cy,cm,cr,cn\r\n${contributionRows.join("\r\n")}\r\n` : "";
  const stabilityRows = results.flatMap((result) => result.caseSnapshot?.scope === "aircraft" ? result.rows.map((row) => [
    result.id, row.caseId, row.alpha, row.cgX, row.cgZ, row.crBeta, row.cyBeta, row.cnBeta,
  ].map((value) => value === undefined ? "" : String(value)).map(escapeCsv).join(",")) : []);
  const stabilitySection = stabilityRows.length ? `\r\n[static_stability]\r\nresult_id,case_id,alpha_deg,cg_x_m,cg_z_m,cr_beta_per_rad,cy_beta_per_rad,cn_beta_per_rad\r\n${stabilityRows.join("\r\n")}\r\n` : "";
  const shapeRows = results.filter((r) => r.caseSnapshot?.scope === "aircraft").map((result) => {
    const shape = result.caseSnapshot?.stabilityShape;
    return [result.id, shape?.kind ?? "rigid", ...(shape?.kind === "fsi" ? [shape.resultId, shape.createdAt, shape.speed, shape.alphaDegrees] : ["", "", "", ""])].map(String).map(escapeCsv).join(",");
  });
  const deformationRows = results.flatMap((result) => {
    const shape = result.caseSnapshot?.stabilityShape;
    return shape?.kind === "manual" ? shape.points.map((p) => [result.id, p.yPosition, p.deflection, p.twist, shape.elasticAxisChordFraction].map(String).map(escapeCsv).join(",")) : [];
  });
  const shapeSection = shapeRows.length ? `\r\n[stability_shapes]\r\nresult_id,shape_kind,fsi_result_id,fsi_created_at,fsi_speed_m_per_s,fsi_alpha_deg\r\n${shapeRows.join("\r\n")}\r\n` : "";
  const deformationSection = deformationRows.length ? `\r\n[manual_deformation]\r\nresult_id,y_m,deflection_m,twist_deg,elastic_axis_chord_fraction\r\n${deformationRows.join("\r\n")}\r\n` : "";
  const massRows = results.flatMap((result) => {
    const properties = result.massProperties;
    const model = result.caseSnapshot?.massModel;
    const pilot = model ? calculatePilotMass(model.pilot) : undefined;
    return properties ? [[result.id, properties.mass, properties.x, properties.z,
      properties.inertia?.xx, properties.inertia?.yy, properties.inertia?.zz, properties.inertia?.xz,
      model?.airframe?.mass, model?.airframe?.x, model?.airframe?.z, pilot?.mass, pilot?.x, pilot?.z,
    ].map((value) => value === undefined ? "" : String(value)).map(escapeCsv).join(",")] : [];
  });
  const massSection = massRows.length ? `\r\n[mass_properties]\r\nresult_id,total_mass_kg,cg_x_m,cg_z_m,Ixx_kg_m2,Iyy_kg_m2,Izz_kg_m2,Ixz_tensor_kg_m2,airframe_mass_kg,airframe_cg_x_m,airframe_cg_z_m,pilot_mass_kg,pilot_cg_x_m,pilot_cg_z_m\r\n${massRows.join("\r\n")}\r\n` : "";
  return `${polarSection}${spanSection}${wholeSection}${contributionSection}${stabilitySection}${shapeSection}${deformationSection}${massSection}`;
}

export function createDesignSummary({ name, analysisCases, analysisResults }: DesignSummaryInput) {
  const caseLines = analysisCases.map((analysisCase) => {
    const result = analysisResults.find((item) => item.caseId === analysisCase.id);
    return result
      ? `- ${analysisCase.name}: CLmax ${formatAnalysisNumber(result.clMax, 3)} / 最大 L/D ${formatAnalysisNumber(result.maxLD, 2)} (${result.status})`
      : `- ${analysisCase.name}: 結果なし (${analysisCase.status})`;
  });
  return [`# ${name} 設計サマリー`, "", `解析ケース: ${analysisCases.length}`, `保存済み結果: ${analysisResults.length}`, "", "## 解析結果", ...caseLines].join("\n");
}

function selectResults(input: AnalysisResultExportInput) {
  const selectedIds = new Set(input.selectedResultIds);
  return input.results.filter((result) => selectedIds.has(result.id));
}

function fileStem(name: string) {
  return name.trim().toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "") || "hpa-design";
}

export function formatAnalysisNumber(value: number, digits: number) {
  const factor = 10 ** digits;
  return (Math.round((value + Number.EPSILON) * factor) / factor).toFixed(digits);
}

function escapeCsv(value: string) {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll("\"", "\"\"")}"` : value;
}
