"""
Unit tests for tida_engine.py verifying calculations against TIDUET4A reference values
and verifying dynamic calculation for custom project specifications.
"""

import unittest
from tida_engine import DesignInputs, calculate_design, generate_llc_gain_curve


class TestTidaEngine(unittest.TestCase):
    def test_tiduet4a_reference_hardware(self):
        # Using TIDUET4A selected hardware components and reference specs
        inp = DesignInputs(
            vac_min=90.0,
            p_out_low=500.0,
            n_override=3.6,
            c_r_selected=0.164e-6,
            l_r_selected=16e-6,
            l_m_selected=144e-6,
            f_sw_min=44200.0,
            delta_vout_pkpk=0.20
        )
        res = calculate_design(inp)
        pfc = res["PFC"]
        llc = res["LLC"]

        # PFC verification
        self.assertAlmostEqual(pfc["i_out_pfc_max"], 2.82, delta=0.02)
        self.assertAlmostEqual(pfc["i_in_rms_max"], 6.30, delta=0.05)
        self.assertAlmostEqual(pfc["i_in_pk_max"], 8.90, delta=0.05)
        self.assertAlmostEqual(pfc["i_in_avg_max"], 5.67, delta=0.05)
        self.assertAlmostEqual(pfc["delta_i_ripple_max"], 2.67, delta=0.05)
        self.assertAlmostEqual(pfc["d_max"], 0.674, delta=0.01)
        self.assertAlmostEqual(pfc["i_l_pk_max"], 10.24, delta=0.05)
        self.assertAlmostEqual(pfc["i_ds_rms_high"], 4.08, delta=0.05)
        self.assertAlmostEqual(pfc["c_out_pfc_min_uF"], 644.0, delta=5.0)

        # LLC verification
        self.assertEqual(llc["n"], 3.6)
        self.assertAlmostEqual(llc["mg_min"], 0.948, delta=0.01)
        self.assertAlmostEqual(llc["mg_max"], 1.296, delta=0.01)
        self.assertAlmostEqual(llc["r_e"], 30.63, delta=0.1)
        self.assertAlmostEqual(llc["f_0_actual_kHz"], 98.3, delta=0.5)
        self.assertAlmostEqual(llc["i_pri_rms"], 6.286, delta=0.05)
        self.assertAlmostEqual(llc["i_r_rms"], 7.658, delta=0.05)
        self.assertAlmostEqual(llc["i_sec_rms"], 22.63, delta=0.05)
        self.assertAlmostEqual(llc["i_ws_rms"], 16.0, delta=0.1)
        self.assertAlmostEqual(llc["i_savg"], 10.185, delta=0.05)
        self.assertAlmostEqual(llc["v_cr_pk"], 442.7, delta=1.0)
        self.assertAlmostEqual(llc["esr_max_mohm"], 6.875, delta=0.05)
        self.assertAlmostEqual(llc["k_blk"], 118.0, delta=0.5)

    def test_dynamic_custom_specs(self):
        # Testing a 48V / 800W design with auto-sizing
        custom_inp = DesignInputs(
            v_out=48.0,
            p_out_high=800.0,
            p_out_llc=800.0,
            f_0_target=110000.0
        )
        res = calculate_design(custom_inp)
        llc = res["LLC"]
        # n should auto calculate: (390/2)/48 = 4.06 -> ~4.1
        self.assertAlmostEqual(llc["n"], 4.1, delta=0.2)
        # Resonant frequency should match target 110 kHz
        self.assertAlmostEqual(llc["f_0_actual_kHz"], 110.0, delta=0.1)
        # Sizing should be non-zero
        self.assertGreater(llc["c_r_selected_uF"], 0.05)
        self.assertGreater(llc["l_r_selected_uH"], 5.0)

    def test_gain_curve(self):
        curve = generate_llc_gain_curve(l_n=9.0, q_e=0.31)
        self.assertGreater(len(curve), 100)
        pt_res = [pt for pt in curve if abs(pt["fn"] - 1.0) < 0.015]
        self.assertTrue(len(pt_res) > 0)
        self.assertAlmostEqual(pt_res[0]["gain"], 1.0, delta=0.02)


    def test_rectifier_topologies(self):
        # Center-tapped vs Full-bridge
        inp_ct = DesignInputs(rectifier_type="center_tapped_sr", v_out=54.0)
        res_ct = calculate_design(inp_ct)
        # For CT: Vds_sec >= 1.2 * 2 * Vout = 129.6V
        self.assertAlmostEqual(res_ct["LLC"]["v_ds_sec_min"], 129.6, delta=0.5)

        inp_fb = DesignInputs(rectifier_type="full_bridge_sr", v_out=54.0)
        res_fb = calculate_design(inp_fb)
        # For FB: Vds_sec >= 1.2 * Vout = 64.8V
        self.assertAlmostEqual(res_fb["LLC"]["v_ds_sec_min"], 64.8, delta=0.5)

    def test_metering_block(self):
        inp = DesignInputs(enable_metering=True, i_meter_max=6.5)
        res = calculate_design(inp)
        meter = res["Meter"]
        self.assertTrue(meter["enabled"])
        self.assertAlmostEqual(meter["r_shunt_calc_mohm"], 6.12, delta=0.05)
        self.assertEqual(meter["r_shunt_recommended_mohm"], 6.0)
        self.assertAlmostEqual(meter["voltage_divider_ratio"], 1201.0, delta=1.0)

    def test_validation_flag_bulk_cap(self):
        # Chosen capacitor under-sized (300uF < 644uF)
        inp = DesignInputs(c_out_chosen_uF=300.0)
        res = calculate_design(inp)
        flags = res["validation_flags"]
        cap_alerts = [f for f in flags if f.get("title") == "Bulk Capacitor Under-Sized"]
        self.assertEqual(len(cap_alerts), 1)


    def test_universal_12v_300w_no_derating(self):
        # 12V / 300W design: no derating at 90V (p_out_low=300W, p_out_high=300W)
        inp = DesignInputs(
            v_ac_min=90.0,
            v_ac_max=264.0,
            v_out=12.0,
            p_out_high=300.0,
            p_out_low=300.0,
            p_out_llc=300.0
        )
        res = calculate_design(inp)
        pfc = res["PFC"]
        llc = res["LLC"]
        # Line current at 90V with 110% overload: (300 * 1.10) / (90 * 0.98 * 0.99) = 3.78A
        self.assertAlmostEqual(pfc["i_in_rms_max"], 3.78, delta=0.05)
        # Turns ratio: (390/2)/12 = 16.25 -> ~16.2 or 16.3
        self.assertAlmostEqual(llc["n"], 16.2, delta=0.2)
        # Secondary capacitor voltage rating should be 20V or 25V, NOT 80V
        self.assertIn(llc["c_sec_voltage_rating"], [20.0, 25.0])
        # Auto-sized bulk capacitor must satisfy hold-up time
        self.assertGreater(pfc["c_out_chosen_uF"], pfc["c_out_pfc_min_uF"])
        # No under-sized warning
        flags = [f for f in res["validation_flags"] if "Under-Sized" in f.get("title", "")]
        self.assertEqual(len(flags), 0)

    def test_industrial_24v_600w(self):
        # 24V / 600W design
        inp = DesignInputs(
            v_out=24.0,
            p_out_high=600.0,
            p_out_llc=600.0
        )
        res = calculate_design(inp)
        llc = res["LLC"]
        # n = (390/2)/24 = 8.125 -> 8.1
        self.assertAlmostEqual(llc["n"], 8.1, delta=0.2)
        # Secondary capacitor voltage rating: 24V * 1.35 = 32.4V -> 35V rating
        self.assertEqual(llc["c_sec_voltage_rating"], 35.0)
        # Secondary FET rating: 2 * 24 * 1.2 = 57.6V -> >= 60V
        self.assertAlmostEqual(llc["v_ds_sec_min"], 57.6, delta=0.5)

    def test_high_power_48v_2000w(self):
        # 2000W design: verify line current, dynamic bulk capacitor and shunt scaling
        inp = DesignInputs(
            v_out=48.0,
            p_out_high=2000.0,
            p_out_low=1000.0,
            p_out_llc=2000.0
        )
        res = calculate_design(inp)
        pfc = res["PFC"]
        meter = res["Meter"]
        # Line current at 180V with 110% overload: (2000 * 1.10) / (180 * 0.98 * 0.99) = 12.60A
        self.assertAlmostEqual(pfc["i_in_rms_max"], 12.60, delta=0.1)
        # Auto-calculated bulk capacitor should scale ~1288uF -> 1360uF
        self.assertGreater(pfc["c_out_chosen_uF"], 1200.0)
        # Meter shunt must scale down so 12A doesn't saturate ADC
        self.assertLessEqual(meter["r_shunt_calc_mohm"], 3.1)
        self.assertLessEqual(meter["r_shunt_recommended_mohm"], 3.0)

    def test_high_frequency_llc_200khz(self):
        # High-frequency 200kHz LLC: verify f_sw_min scales dynamically (~90 kHz) instead of hardcoded 44.2 kHz
        inp = DesignInputs(
            f_0_target=200000.0
        )
        res = calculate_design(inp)
        llc = res["LLC"]
        self.assertAlmostEqual(llc["f_0_actual_kHz"], 200.0, delta=1.0)
        # f_sw_min should be around 200 * 0.44 = ~88 kHz, definitely > 70 kHz
        self.assertGreater(llc["f_sw_min_kHz"], 70.0)
        self.assertLess(llc["f_sw_min_kHz"], 120.0)

    def test_multi_project_matrix_integrity(self):
        # Ensure diverse real-world custom projects calculate cleanly without exceptions
        custom_projects = [
            {"v_out": 12.0, "p_out": 300.0, "vac_min": 90.0, "vac_max": 265.0, "f_0_target": 120000.0},
            {"v_out": 24.0, "p_out": 600.0, "vac_min": 180.0, "vac_max": 265.0, "f_0_target": 100000.0},
            {"v_out": 36.0, "p_out": 720.0, "vac_min": 195.0, "vac_max": 265.0, "f_0_target": 95000.0},
            {"v_out": 48.0, "p_out": 1500.0, "vac_min": 180.0, "vac_max": 265.0, "f_0_target": 100000.0},
            {"v_out": 54.0, "p_out": 1000.0, "vac_min": 195.0, "vac_max": 265.0, "f_0_target": 100000.0},
        ]
        for proj in custom_projects:
            inp = DesignInputs(**proj)
            res = calculate_design(inp)
            self.assertIn("PFC", res)
            self.assertIn("LLC", res)
            self.assertIn("Meter", res)
            self.assertIn("BOM", res)
            self.assertGreater(res["PFC"]["l_bst_recommended_uH"], 0)
            self.assertGreater(res["PFC"]["c_out_pfc_recommended_uF"], 0)
            self.assertGreater(res["LLC"]["n"], 0)
            self.assertGreater(res["LLC"]["f_0_actual_kHz"], 0)

    def test_bom_stress_and_zero_ic_names(self):
        inp = DesignInputs(enable_metering=True, delta_vout_pkpk=0.20)
        res = calculate_design(inp)
        bom = res["BOM"]
        self.assertGreaterEqual(len(bom), 14)

        prohibited_ic_tokens = ["UCC28180", "UCC256403", "UCC24624", "UCC25640", "MSP430", "INA180", "UCC27517", "UCC28911"]

        import re
        for item in bom:
            self.assertIn("stage", item)
            self.assertIn("component", item)
            self.assertIn("calculated_stress", item)
            self.assertIn("recommended_part", item)
            self.assertIn("notes", item)

            combined_text = f"{item['component']} {item['calculated_stress']} {item['recommended_part']} {item['notes']}"
            for token in prohibited_ic_tokens:
                self.assertNotIn(token, combined_text, f"Found proprietary IC name '{token}' in BOM item: {item['component']}")

            # Assert zero section or equation citations in BOM notes
            self.assertFalse(re.search(r"Section\s+\d", combined_text, re.IGNORECASE), f"Found section citation in BOM: {combined_text}")
            self.assertFalse(re.search(r"\(Eq\.?\s*\d", combined_text, re.IGNORECASE), f"Found Eq citation in BOM: {combined_text}")

        for flag in res["validation_flags"]:
            msg = f"{flag.get('title', '')} {flag.get('message', '')}"
            for token in prohibited_ic_tokens:
                self.assertNotIn(token, msg, f"Found proprietary IC name '{token}' in validation flag: {msg}")

        # Verify stress metrics against datasheet
        llc = res["LLC"]
        pfc = res["PFC"]
        self.assertAlmostEqual(llc["v_ds_pri_min"], 615.0, delta=1.0)
        self.assertAlmostEqual(llc["v_ds_sec_min"], 129.6, delta=1.0)
        self.assertAlmostEqual(llc["i_d_sec_min"], 10.185, delta=0.05)
        self.assertAlmostEqual(llc["i_cout_rms"], 8.95, delta=0.05)
        self.assertAlmostEqual(llc["esr_max_mohm"], 6.875, delta=0.05)
        self.assertGreater(pfc["i_cbulk_rms"], 0.0)


if __name__ == "__main__":
    unittest.main()

