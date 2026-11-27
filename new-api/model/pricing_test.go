package model

import (
	"math"
	"testing"

	"github.com/QuantumNous/new-api/setting/ratio_setting"
)

func TestBuildParamPricingForSeedance(t *testing.T) {
	meta := &Model{
		ModelName: "doubao-seedance-2-0-260128",
		ParamsDef: `[
			{"key":"duration","type":"enum","label":"时长","default":4,
			 "options":[
			   {"value":4,"label":"4s"},
			   {"value":6,"label":"6s"}
			 ]},
			{"key":"resolution","type":"enum","label":"分辨率","default":"480p",
			 "options":[{"value":"480p","label":"480p"},{"value":"720p","label":"720p"},{"value":"1080p","label":"1080p"},{"value":"4k","label":"4K"}]}
		]`,
	}

	pricing := buildParamPricing("doubao-seedance-2-0-260128", meta)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Currency != "CNY" {
		t.Fatalf("currency = %q", pricing.Currency)
	}
	if pricing.BillingMode != "linear_by_duration_and_resolution" {
		t.Fatalf("billing mode = %q", pricing.BillingMode)
	}
	if len(pricing.Results) != 8 {
		t.Fatalf("len(results) = %d", len(pricing.Results))
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("video:480p:4s", 1.0*4)
	assertSpecPriceCNY("video:480p:6s", 1.0*6)
	assertSpecPriceCNY("video:720p:4s", 1.2*4)
	assertSpecPriceCNY("video:720p:6s", 1.2*6)
	assertSpecPriceCNY("video:1080p:4s", 3.0*4)
	assertSpecPriceCNY("video:1080p:6s", 3.0*6)
	assertSpecPriceCNY("video:4k:4s", 6.0*4)
	assertSpecPriceCNY("video:4k:6s", 6.0*6)
}

func TestBuildParamPricingForSeedance25UsesOnePointFiveTimesSeedance20(t *testing.T) {
	meta := &Model{
		ModelName: "doubao-seedance-2-5-260628",
		ParamsDef: `[
			{"key":"duration","type":"enum","label":"时长","default":4,
			 "options":[{"value":4,"label":"4s"},{"value":6,"label":"6s"}]},
			{"key":"resolution","type":"enum","label":"分辨率","default":"720p",
			 "options":[{"value":"480p","label":"480p"},{"value":"720p","label":"720p"},{"value":"1080p","label":"1080p"},{"value":"4k","label":"4K"}]}
		]`,
	}

	pricing := buildParamPricing("doubao-seedance-2-5-260628", meta)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if len(pricing.Results) != 8 {
		t.Fatalf("len(results) = %d, want 8", len(pricing.Results))
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("video:480p:4s", 1.5*4)
	assertSpecPriceCNY("video:480p:6s", 1.5*6)
	assertSpecPriceCNY("video:720p:4s", 1.8*4)
	assertSpecPriceCNY("video:720p:6s", 1.8*6)
	assertSpecPriceCNY("video:1080p:4s", 4.5*4)
	assertSpecPriceCNY("video:1080p:6s", 4.5*6)
	assertSpecPriceCNY("video:4k:4s", 9.0*4)
	assertSpecPriceCNY("video:4k:6s", 9.0*6)
}

func TestBuildParamPricingForSeedanceFaceAddsTenPercent(t *testing.T) {
	meta := &Model{
		ModelName: "doubao-seedance-2.0-face",
		ParamsDef: `[
			{"key":"duration","type":"enum","label":"时长","default":4,
			 "options":[
			   {"value":4,"label":"4s"},
			   {"value":6,"label":"6s"}
			 ]},
			{"key":"resolution","type":"enum","label":"分辨率","default":"480p",
			 "options":[{"value":"480p","label":"480p"},{"value":"720p","label":"720p"}]}
		]`,
	}

	pricing := buildParamPricing("doubao-seedance-2.0-face", meta)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Formula != "480p: price_cny = duration_seconds * 1.09; 720p: price_cny = duration_seconds * 2.34; 1080p: price_cny = duration_seconds * 5.47" {
		t.Fatalf("formula = %q", pricing.Formula)
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("video:480p:4s", 1.0862*4)
	assertSpecPriceCNY("video:480p:6s", 1.0862*6)
	assertSpecPriceCNY("video:720p:4s", 2.3389*4)
	assertSpecPriceCNY("video:720p:6s", 2.3389*6)
	assertSpecPriceCNY("video:1080p:4s", 5.4750*4)
}

func TestBuildParamPricingForSeedanceFastFaceAddsTenPercent(t *testing.T) {
	meta := &Model{
		ModelName: "doubao-seedance-2.0-fast-face",
		ParamsDef: `[
			{"key":"duration","type":"enum","label":"时长","default":4,
			 "options":[
			   {"value":4,"label":"4s"},
			   {"value":6,"label":"6s"}
			 ]},
			{"key":"resolution","type":"enum","label":"分辨率","default":"480p",
			 "options":[{"value":"480p","label":"480p"},{"value":"720p","label":"720p"}]}
		]`,
	}

	pricing := buildParamPricing("doubao-seedance-2.0-fast-face", meta)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Formula != "480p: price_cny = duration_seconds * 0.88; 720p: price_cny = duration_seconds * 1.88" {
		t.Fatalf("formula = %q", pricing.Formula)
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("video:480p:4s", 0.8760*4)
	assertSpecPriceCNY("video:480p:6s", 0.8760*6)
	assertSpecPriceCNY("video:720p:4s", 1.8834*4)
	assertSpecPriceCNY("video:720p:6s", 1.8834*6)
}

func TestBuildParamPricingForGptImage2UsesTwoXSimpleSpecs(t *testing.T) {
	pricing := buildParamPricing("gpt-image-2", nil)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Currency != "CNY" {
		t.Fatalf("currency = %q", pricing.Currency)
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("image:1k", 0.2)
	assertSpecPriceCNY("image:2k", 0.3)
	assertSpecPriceCNY("image:4k", 0.4)
}

func TestBuildParamPricingForGeminiImageOfficialUsesFourTimesPremiumCNY(t *testing.T) {
	pricing := buildParamPricing("gemini-3.1-flash-image-preview-official", nil)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Currency != "CNY" {
		t.Fatalf("currency = %q", pricing.Currency)
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("image:0.5k", 0.3)
	assertSpecPriceCNY("image:1k", 0.3)
	assertSpecPriceCNY("image:2k", 0.4)
	assertSpecPriceCNY("image:4k", 0.5)
}

func TestFixedImageBasePriceCNYUsesLowestSpec(t *testing.T) {
	gptImage2Price, ok := fixedImageBasePriceCNY("gpt-image-2")
	if !ok {
		t.Fatal("expected gpt-image-2 base price")
	}
	if math.Abs(gptImage2Price-0.2) > 1e-9 {
		t.Fatalf("gpt-image-2 base price = %.6f", gptImage2Price)
	}

	officialPrice, ok := fixedImageBasePriceCNY("gpt-image-2-official")
	if !ok {
		t.Fatal("expected gpt-image-2-official base price")
	}
	if math.Abs(officialPrice-0.4) > 1e-9 {
		t.Fatalf("gpt-image-2-official base price = %.6f", officialPrice)
	}
}

func TestBuildParamPricingForGptImage2OfficialUsesSimpleSpecs(t *testing.T) {
	pricing := buildParamPricing("gpt-image-2-official", nil)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Currency != "CNY" {
		t.Fatalf("currency = %q", pricing.Currency)
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("image:1k", 0.4)
	assertSpecPriceCNY("image:2k", 0.6)
	assertSpecPriceCNY("image:4k", 0.8)
}

func TestBuildParamPricingForSora2UsesFixedDurationPrices(t *testing.T) {
	meta := &Model{
		ModelName: "sora2",
		ParamsDef: `[
			{"key":"duration","type":"enum","label":"时长","default":4,
			 "options":[
			   {"value":4,"label":"4s"},
			   {"value":8,"label":"8s"},
			   {"value":12,"label":"12s"}
			 ]},
			{"key":"resolution","type":"enum","label":"分辨率","default":"720p",
			 "options":[{"value":"720p","label":"720p"}]}
		]`,
	}

	pricing := buildParamPricing("sora2", meta)
	if pricing == nil {
		t.Fatal("expected param pricing")
	}
	if pricing.Currency != "CNY" {
		t.Fatalf("currency = %q", pricing.Currency)
	}

	assertSpecPriceCNY := func(specKey string, want float64) {
		t.Helper()
		for _, item := range pricing.Results {
			if item.SpecKey != specKey {
				continue
			}
			if math.Abs(item.PriceCNY-want) > 1e-9 {
				t.Fatalf("%s price_cny = %.6f, want %.6f", specKey, item.PriceCNY, want)
			}
			return
		}
		t.Fatalf("spec %s not found", specKey)
	}

	assertSpecPriceCNY("video:standard:4s", 2.0)
	assertSpecPriceCNY("video:standard:8s", 4.0)
	assertSpecPriceCNY("video:standard:12s", 6.0)
	assertSpecPriceCNY("video:pro:4s", 7.5)
	assertSpecPriceCNY("video:pro:8s", 15.0)
	assertSpecPriceCNY("video:pro:12s", 22.5)
}

func TestGPTImage25ToapisPricingAndIdentity(t *testing.T) {
	for _, name := range []string{"gpt-image-2.5-flare", "gpt-image-2.5-sunburst", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst"} {
		if CanonicalModelKey(name) != name {
			t.Fatalf("%s must remain an independent model", name)
		}
		candidates := RoutingModelCandidates(name)
		if len(candidates) != 1 || candidates[0] != name {
			t.Fatalf("%s unexpectedly routes to %v", name, candidates)
		}
		got, want := fixedImagePricingRules(name), fixedImagePricingRules("gpt-image-2")
		if len(got) != len(want) {
			t.Fatalf("%s pricing tiers differ", name)
		}
		for i := range want {
			if got[i] != want[i] {
				t.Fatalf("%s tier %d differs from GPT Image 2", name, i)
			}
		}
	}
}

func TestExtractDurationOptionsSupportsMinMaxRangeAndCap(t *testing.T) {
	meta := &Model{
		ModelName: "magi-2",
		ParamsDef: `[{"key":"duration","type":"number","default":5,"min":4,"max":30,"step":1}]`,
	}
	got := extractDurationOptions(meta)
	if len(got) != 27 || got[0] != 4 || got[len(got)-1] != 30 {
		t.Fatalf("durations = %v, want 4..30", got)
	}

	capped := extractDurationOptions(&Model{
		ModelName: "long-video",
		ParamsDef: `[{"key":"duration","type":"number","min":5,"max":90,"step":5}]`,
	})
	if len(capped) != 12 || capped[0] != 5 || capped[len(capped)-1] != 60 {
		t.Fatalf("capped durations = %v, want 5..60 step 5", capped)
	}
}

func TestBuildParamPricingForMagi2TracksLiveModelPrice(t *testing.T) {
	priceBefore := ratio_setting.ModelPrice2JSONString()
	t.Cleanup(func() {
		_ = ratio_setting.UpdateModelPriceByJSONString(priceBefore)
	})
	if err := ratio_setting.UpdateModelPriceByJSONString(`{"magi-2":0.84}`); err != nil {
		t.Fatal(err)
	}

	meta := &Model{
		ModelName: "magi-2",
		Kind:      "video",
		ParamsDef: `[
			{"key":"duration","type":"number","default":5,"min":4,"max":30,"step":1},
			{"key":"resolution","type":"enum","default":"1080p","options":[{"value":"1080p","label":"1080P"}]}
		]`,
	}
	pricing := buildParamPricing("magi-2", meta)
	if pricing == nil {
		t.Fatal("expected param pricing for magi-2")
	}
	if pricing.Currency != "CNY" || pricing.BillingMode != "linear_by_duration_and_resolution" {
		t.Fatalf("unexpected header: %+v", pricing)
	}
	if len(pricing.UnitPrices) != 1 || pricing.UnitPrices[0].Resolution != "1080p" || math.Abs(pricing.UnitPrices[0].CnyPerSecond-0.84) > 1e-9 {
		t.Fatalf("unit_prices = %+v", pricing.UnitPrices)
	}
	if len(pricing.Results) != 27 {
		t.Fatalf("len(results) = %d, want 27 (4..30s)", len(pricing.Results))
	}
	for _, r := range pricing.Results {
		if r.SpecKey == "video:1080p:5s" && math.Abs(r.PriceCNY-4.20) > 1e-9 {
			t.Fatalf("5s price = %v, want 4.20", r.PriceCNY)
		}
		if r.SpecKey == "video:1080p:30s" && math.Abs(r.PriceCNY-25.20) > 1e-9 {
			t.Fatalf("30s price = %v, want 25.20", r.PriceCNY)
		}
	}

	// Updating options.ModelPrice must immediately reflect in UnitPrices and Results.
	if err := ratio_setting.UpdateModelPriceByJSONString(`{"magi-2":1.00}`); err != nil {
		t.Fatal(err)
	}
	updated := buildParamPricing("magi-2", meta)
	if updated == nil || len(updated.UnitPrices) != 1 || math.Abs(updated.UnitPrices[0].CnyPerSecond-1.00) > 1e-9 {
		t.Fatalf("updated unit_prices = %+v", updated)
	}
}

func TestBuildParamPricingForDynamicFutureVideoModel(t *testing.T) {
	priceBefore := ratio_setting.ModelPrice2JSONString()
	t.Cleanup(func() {
		_ = ratio_setting.UpdateModelPriceByJSONString(priceBefore)
	})
	if err := ratio_setting.UpdateModelPriceByJSONString(`{"future-vid-x":0.60}`); err != nil {
		t.Fatal(err)
	}

	meta := &Model{
		ModelName: "future-vid-x",
		Kind:      "video",
		ParamsDef: `[
			{"key":"duration","type":"number","min":4,"max":8,"step":2},
			{"key":"resolution","type":"enum","options":[{"value":"720p","label":"720P"},{"value":"1080p","label":"1080P"}]},
			{"key":"billing","type":"object","metadata":{"billingMode":"linear_by_duration_and_resolution","cnyPerSecondByResolution":{"720p":0.60,"1080p":1.20}}}
		]`,
	}
	pricing := buildParamPricing("future-vid-x", meta)
	if pricing == nil {
		t.Fatal("expected dynamic param pricing for future-vid-x")
	}
	if len(pricing.UnitPrices) != 2 {
		t.Fatalf("unit_prices = %+v, want 2", pricing.UnitPrices)
	}
	if len(pricing.Results) != 6 {
		t.Fatalf("len(results) = %d, want 6 (2 resolutions x 3 durations)", len(pricing.Results))
	}
	for _, r := range pricing.Results {
		if r.SpecKey == "video:720p:6s" && math.Abs(r.PriceCNY-3.60) > 1e-9 {
			t.Fatalf("video:720p:6s = %v, want 3.60", r.PriceCNY)
		}
		if r.SpecKey == "video:1080p:8s" && math.Abs(r.PriceCNY-9.60) > 1e-9 {
			t.Fatalf("video:1080p:8s = %v, want 9.60", r.PriceCNY)
		}
	}
}
