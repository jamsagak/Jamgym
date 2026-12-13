import { describe, expect, it } from "vitest";
import { formatInjuryAreas, injuryAreas, isRiskyForInjuries } from "./injuries";

describe("injuryAreas", () => {
  it("recognizes the areas members name, with or without accents", () => {
    expect(injuryAreas("Me molesta la rodilla derecha al hacer sentadilla")).toEqual(["knee"]);
    expect(injuryAreas("tendinitis en el HOMBRO y la muneca")).toEqual(["shoulder", "wrist"]);
    expect(injuryAreas("Dolor lumbar")).toEqual(["lower_back"]);
    expect(injuryAreas("me duele la espalda baja")).toEqual(["lower_back"]);
    expect(injuryAreas("hernia discal L5")).toEqual(["lower_back"]);
    expect(injuryAreas("epicondilitis (codo de tenista)")).toEqual(["elbow"]);
    expect(injuryAreas("esguince de tobillo")).toEqual(["ankle"]);
    expect(injuryAreas("menisco operado")).toEqual(["knee"]);
  });

  it("ignores text without a known area", () => {
    expect(injuryAreas("")).toEqual([]);
    expect(injuryAreas(null)).toEqual([]);
    expect(injuryAreas("asma leve")).toEqual([]);
    expect(injuryAreas("contractura en la espalda alta")).toEqual([]);
  });
});

describe("isRiskyForInjuries", () => {
  it("knee: squats, lunges, leg press, extensions and impact", () => {
    for (const name of ["Sentadilla", "Sentadilla goblet", "Zancadas", "Sentadilla búlgara", "Prensa", "Extensión de cuádriceps", "Step-up con mancuernas", "Correr en cinta", "Saltar la cuerda", "Escaladora"]) {
      expect(isRiskyForInjuries(name, ["knee"]), name).toBe(true);
    }
    for (const name of ["Curl femoral", "Hip thrust", "Puente de glúteo", "Bicicleta estática", "Caminata en cinta"]) {
      expect(isRiskyForInjuries(name, ["knee"]), name).toBe(false);
    }
  });

  it("shoulder: overhead pressing, raises, upright rows, dips and hanging", () => {
    for (const name of ["Press militar", "Press de hombros con mancuernas", "Press Arnold", "Elevaciones laterales", "Elevaciones frontales", "Remo al mentón", "Fondos", "Dominadas"]) {
      expect(isRiskyForInjuries(name, ["shoulder"]), name).toBe(true);
    }
    for (const name of ["Face pull", "Remo sentado en máquina", "Press de pecho en máquina", "Curl martillo"]) {
      expect(isRiskyForInjuries(name, ["shoulder"]), name).toBe(false);
    }
  });

  it("lower back: deadlifts, barbell squats and rows, swings", () => {
    for (const name of ["Peso muerto", "Peso muerto rumano con mancuernas", "Sentadilla", "Sentadilla frontal", "Remo con barra", "Remo en T", "Buenos días", "Swing con kettlebell", "Hiperextensiones"]) {
      expect(isRiskyForInjuries(name, ["lower_back"]), name).toBe(true);
    }
    for (const name of ["Sentadilla goblet", "Prensa", "Remo sentado en máquina", "Jalón al pecho", "Plancha"]) {
      expect(isRiskyForInjuries(name, ["lower_back"]), name).toBe(false);
    }
  });

  it("wrist, elbow and ankle", () => {
    expect(isRiskyForInjuries("Flexiones", ["wrist"])).toBe(true);
    expect(isRiskyForInjuries("Press de banca", ["wrist"])).toBe(true);
    expect(isRiskyForInjuries("Press de banca con mancuernas", ["wrist"])).toBe(false);
    expect(isRiskyForInjuries("Press francés", ["elbow"])).toBe(true);
    expect(isRiskyForInjuries("Extensión de tríceps con cuerda", ["elbow"])).toBe(true);
    expect(isRiskyForInjuries("Curl martillo", ["elbow"])).toBe(false);
    expect(isRiskyForInjuries("Elevación de talones", ["ankle"])).toBe(true);
    expect(isRiskyForInjuries("Bicicleta estática", ["ankle"])).toBe(false);
  });

  it("nothing is risky without injured areas", () => {
    expect(isRiskyForInjuries("Sentadilla", [])).toBe(false);
  });
});

describe("formatInjuryAreas", () => {
  it("joins the areas with their articles", () => {
    expect(formatInjuryAreas(["knee"])).toBe("la rodilla");
    expect(formatInjuryAreas(["knee", "shoulder"])).toBe("la rodilla y el hombro");
    expect(formatInjuryAreas(["knee", "shoulder", "elbow"])).toBe("la rodilla, el hombro y el codo");
  });
});
