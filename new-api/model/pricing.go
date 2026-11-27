package model

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"

	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/setting/ratio_setting"
	"github.com/QuantumNous/new-api/types"
)

type Pricing struct {
	ModelKind              string                  `json:"model_kind,omitempty"`
	ChannelTextPrices      []ChannelTextPrice      `json:"channel_text_prices,omitempty"`
	ModelName              string                  `json:"model_name"`
	Description            string                  `json:"description,omitempty"`
	Icon                   string                  `json:"icon,omitempty"`
	Tags                   string                  `json:"tags,omitempty"`
	VendorID               int                     `json:"vendor_id,omitempty"`
	QuotaType              int                     `json:"quota_type"`
	ModelRatio             float64                 `json:"model_ratio"`
	ModelPrice             float64                 `json:"model_price"`
	OwnerBy                string                  `json:"owner_by"`
	CompletionRatio        float64                 `json:"completion_ratio"`
	CacheRatio             *float64                `json:"cache_ratio,omitempty"`
	CreateCacheRatio       *float64                `json:"create_cache_ratio,omitempty"`
	ImageRatio             *float64                `json:"image_ratio,omitempty"`
	AudioRatio             *float64                `json:"audio_ratio,omitempty"`
	AudioCompletionRatio   *float64                `json:"audio_completion_ratio,omitempty"`
	EnableGroup            []string                `json:"enable_groups"`
	SupportedEndpointTypes []constant.EndpointType `json:"supported_endpoint_types"`
	PricingVersion         string                  `json:"pricing_version,omitempty"`
	ParamPricing           *ParamPricing           `json:"param_pricing,omitempty"`
}

type ParamPricing struct {
	Currency    string                  `json:"currency"`
	BillingMode string                  `json:"billing_mode"`
	Formula     string                  `json:"formula,omitempty"`
	UnitPrices  []ParamPricingUnitPrice `json:"unit_prices,omitempty"`
	Results     []ParamPricingResult    `json:"results,omitempty"`
}

type ParamPricingUnitPrice struct {
	Resolution   string  `json:"resolution"`
	CnyPerSecond float64 `json:"cny_per_second"`
}

// DefaultMagi2PricePerSecondCNY is the default retail per-second RMB price for
// magi-2 (ToAPIs cost ¥0.56/s × 1.5 = ¥0.84/s). Live pricing prefers
// options.ModelPrice["magi-2"] when configured.
const DefaultMagi2PricePerSecondCNY = 0.84

type ParamPricingResult struct {
	SpecKey         string  `json:"spec_key"`
	DurationSeconds int     `json:"duration_seconds"`
	Resolution      string  `json:"resolution"`
	Quality         string  `json:"quality,omitempty"`
	PriceUSD        float64 `json:"price_usd"`
	PriceCNY        float64 `json:"price_cny,omitempty"`
	PriceDisplayUSD string  `json:"price_display_usd"`
	PriceDisplayCNY string  `json:"price_display_cny,omitempty"`
}

type PricingVendor struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Icon        string `json:"icon,omitempty"`
}

var (
	pricingMap           []Pricing
	vendorsList          []PricingVendor
	supportedEndpointMap map[string]common.EndpointInfo
	lastGetPricingTime   time.Time
	updatePricingLock    sync.Mutex

	// 缓存映射：模型名 -> 启用分组 / 计费类型 / kind
	modelEnableGroups     = make(map[string][]string)
	modelQuotaTypeMap     = make(map[string]int)
	modelKindMap          = make(map[string]string)
	modelEnableGroupsLock = sync.RWMutex{}
)

type linearVideoPricingRule struct {
	resolution   string
	cnyPerSecond float64
}

type fixedImagePricingRule struct {
	specKey           string
	aspectRatio       string
	resolution        string
	quality           string
	apimartCurrentUSD float64
	cnyPrice          float64 // when > 0, used directly instead of apimartCurrentUSD conversion
}

// Rates in CNY per second.
// Tanva keeps model pricing in RMB, and new-api ModelPrice/ParamPricing also
// uses RMB 1:1 rather than upstream USD conversion.
var linearVideoPricingRules = map[string][]linearVideoPricingRule{
	// Seedance 2.5 is priced at 1.5x the matching Seedance 2.0 tier.
	"doubao-seedance-2-5-260628": {
		{resolution: "480p", cnyPerSecond: 1.5000},
		{resolution: "720p", cnyPerSecond: 1.8000},
		{resolution: "1080p", cnyPerSecond: 4.5000},
		{resolution: "4k", cnyPerSecond: 9.0000},
	},
	// legacy model IDs (260128 snapshot) — same rates as 2.0 base
	"doubao-seedance-2-0-260128": {
		{resolution: "480p", cnyPerSecond: 1.0000},
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 3.0000},
		{resolution: "4k", cnyPerSecond: 6.0000},
	},
	"doubao-seedance-2-0-fast-260128": {
		{resolution: "480p", cnyPerSecond: 0.8060},
		{resolution: "720p", cnyPerSecond: 0.9660},
	},
	"doubao-seedance-2.0": {
		{resolution: "480p", cnyPerSecond: 1.0000},
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 3.0000},
		{resolution: "4k", cnyPerSecond: 6.0000},
	},
	"doubao-seedance-2.0-apimart": {
		{resolution: "480p", cnyPerSecond: 1.0000},
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 3.0000},
		{resolution: "4k", cnyPerSecond: 6.0000},
	},
	"doubao-seedance-2.0-fast": {
		{resolution: "480p", cnyPerSecond: 0.8060},
		{resolution: "720p", cnyPerSecond: 0.9660},
	},
	"doubao-seedance-2.0-fast-apimart": {
		{resolution: "480p", cnyPerSecond: 0.8060},
		{resolution: "720p", cnyPerSecond: 0.9660},
	},
	// doubao-seedance-2.0-face: $0.124/s, $0.267/s, $0.625/s × 7.3 × 1.2
	"doubao-seedance-2.0-face": {
		{resolution: "480p", cnyPerSecond: 1.0862},
		{resolution: "720p", cnyPerSecond: 2.3389},
		{resolution: "1080p", cnyPerSecond: 5.4750},
	},
	"doubao-seedance-2.0-face-apimart": {
		{resolution: "480p", cnyPerSecond: 1.0862},
		{resolution: "720p", cnyPerSecond: 2.3389},
		{resolution: "1080p", cnyPerSecond: 5.4750},
	},
	// doubao-seedance-2.0-fast-face: $0.1/s, $0.215/s × 7.3 × 1.2 (no 1080p)
	"doubao-seedance-2.0-fast-face": {
		{resolution: "480p", cnyPerSecond: 0.8760},
		{resolution: "720p", cnyPerSecond: 1.8834},
	},
	"doubao-seedance-2.0-fast-face-apimart": {
		{resolution: "480p", cnyPerSecond: 0.8760},
		{resolution: "720p", cnyPerSecond: 1.8834},
	},
	// Seedance 1.5-pro via ark-doubao-video direct (VolcEngine snapshot id).
	// NOTE: rates mirror the Seedance 2.0 base for now — operator should verify
	// against the actual VolcEngine 1.5-pro price list.
	"doubao-seedance-1-5-pro-251215": {
		{resolution: "480p", cnyPerSecond: 1.0000},
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 3.0000},
	},
	// Wan family follows Tanva DashScope pricing.
	"wan2.7-videoedit": {
		{resolution: "720p", cnyPerSecond: 0.8000},
		{resolution: "1080p", cnyPerSecond: 1.2000},
	},
	"wan2.7-videoedit-apimart": {
		{resolution: "720p", cnyPerSecond: 0.8000},
		{resolution: "1080p", cnyPerSecond: 1.2000},
	},
	"wan2.6-t2v": {
		{resolution: "720p", cnyPerSecond: 0.8000},
		{resolution: "1080p", cnyPerSecond: 1.2000},
	},
	"wan2.6-i2v": {
		{resolution: "720p", cnyPerSecond: 0.8000},
		{resolution: "1080p", cnyPerSecond: 1.2000},
	},
	"wan2.6-r2v": {
		{resolution: "720p", cnyPerSecond: 0.8000},
		{resolution: "1080p", cnyPerSecond: 1.2000},
	},
	"wan3.0-video": {
		{resolution: "480p", cnyPerSecond: 0.45},
		{resolution: "720p", cnyPerSecond: 0.90},
		{resolution: "1080p", cnyPerSecond: 1.80},
	},
	"wan2.7-i2v": {
		{resolution: "720p", cnyPerSecond: 0.8000},
		{resolution: "1080p", cnyPerSecond: 1.2000},
	},
	"happyhorse-1.0-r2v": {
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 2.0000},
	},
	"happyhorse-1.0-i2v": {
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 2.0000},
	},
	"happyhorse-1.0-t2v": {
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 2.0000},
	},
	"happyhorse-1.0-video-edit": {
		{resolution: "720p", cnyPerSecond: 1.2000},
		{resolution: "1080p", cnyPerSecond: 2.0000},
	},
	// Kling 2.6 via Tencent VOD.
	"kling-v2-6": {
		{resolution: "720p", cnyPerSecond: 0.3000},
		{resolution: "1080p", cnyPerSecond: 0.5000},
		{resolution: "2k", cnyPerSecond: 0.7500},
		{resolution: "4k", cnyPerSecond: 1.1200},
		{resolution: "720p+sound", cnyPerSecond: 0.6000},
		{resolution: "1080p+sound", cnyPerSecond: 1.0000},
		{resolution: "2k+sound", cnyPerSecond: 1.5000},
		{resolution: "4k+sound", cnyPerSecond: 2.2500},
	},
	"kling-v2-6-apimart": {
		{resolution: "720p", cnyPerSecond: 0.3000},
		{resolution: "1080p", cnyPerSecond: 0.5000},
		{resolution: "2k", cnyPerSecond: 0.7500},
		{resolution: "4k", cnyPerSecond: 1.1200},
		{resolution: "720p+sound", cnyPerSecond: 0.6000},
		{resolution: "1080p+sound", cnyPerSecond: 1.0000},
		{resolution: "2k+sound", cnyPerSecond: 1.5000},
		{resolution: "4k+sound", cnyPerSecond: 2.2500},
	},
	// Kling 3.0 via Tencent VOD.
	"kling-v3": {
		{resolution: "720p", cnyPerSecond: 0.6000},
		{resolution: "1080p", cnyPerSecond: 0.8000},
		{resolution: "2k", cnyPerSecond: 1.0000},
		{resolution: "4k", cnyPerSecond: 1.2000},
		{resolution: "720p+sound", cnyPerSecond: 0.9000},
		{resolution: "1080p+sound", cnyPerSecond: 1.2000},
		{resolution: "2k+sound", cnyPerSecond: 1.5000},
		{resolution: "4k+sound", cnyPerSecond: 2.0000},
	},
	"kling-v3-apimart": {
		{resolution: "720p", cnyPerSecond: 0.6000},
		{resolution: "1080p", cnyPerSecond: 0.8000},
		{resolution: "2k", cnyPerSecond: 1.0000},
		{resolution: "4k", cnyPerSecond: 1.2000},
		{resolution: "720p+sound", cnyPerSecond: 0.9000},
		{resolution: "1080p+sound", cnyPerSecond: 1.2000},
		{resolution: "2k+sound", cnyPerSecond: 1.5000},
		{resolution: "4k+sound", cnyPerSecond: 2.0000},
	},
	// Kling O3/Omni Tencent VOD rules retain separate no-reference/reference specs.
	"kling-v3-omni": {
		{resolution: "720p", cnyPerSecond: 0.6000},
		{resolution: "1080p", cnyPerSecond: 0.8000},
		{resolution: "2k", cnyPerSecond: 1.0000},
		{resolution: "4k", cnyPerSecond: 1.2000},
		{resolution: "720p+sound", cnyPerSecond: 0.8000},
		{resolution: "1080p+sound", cnyPerSecond: 1.0000},
		{resolution: "2k+sound", cnyPerSecond: 1.2000},
		{resolution: "4k+sound", cnyPerSecond: 1.5000},
		{resolution: "720p+video", cnyPerSecond: 0.9000},
		{resolution: "1080p+video", cnyPerSecond: 1.2000},
		{resolution: "2k+video", cnyPerSecond: 1.5000},
		{resolution: "4k+video", cnyPerSecond: 2.0000},
	},
	"kling-v3-omni-apimart": {
		{resolution: "720p", cnyPerSecond: 0.6000},
		{resolution: "1080p", cnyPerSecond: 0.8000},
		{resolution: "2k", cnyPerSecond: 1.0000},
		{resolution: "4k", cnyPerSecond: 1.2000},
		{resolution: "720p+sound", cnyPerSecond: 0.8000},
		{resolution: "1080p+sound", cnyPerSecond: 1.0000},
		{resolution: "2k+sound", cnyPerSecond: 1.2000},
		{resolution: "4k+sound", cnyPerSecond: 1.5000},
		{resolution: "720p+video", cnyPerSecond: 0.9000},
		{resolution: "1080p+video", cnyPerSecond: 1.2000},
		{resolution: "2k+video", cnyPerSecond: 1.5000},
		{resolution: "4k+video", cnyPerSecond: 2.0000},
	},
	"vidu-q3": {
		{resolution: "turbo-540p", cnyPerSecond: 0.2500},
		{resolution: "turbo-720p", cnyPerSecond: 0.3750},
		{resolution: "turbo-1080p", cnyPerSecond: 0.5000},
		{resolution: "q3-720p", cnyPerSecond: 0.9375},
		{resolution: "q3-1080p", cnyPerSecond: 1.0000},
	},
	"vidu-q3-tencent": {
		{resolution: "q3-ref-540p", cnyPerSecond: 0.3130},
		{resolution: "q3-ref-720p", cnyPerSecond: 0.6250},
		{resolution: "q3-ref-1080p", cnyPerSecond: 0.7820},
		{resolution: "q3-pro-540p", cnyPerSecond: 0.3130},
		{resolution: "q3-pro-720p", cnyPerSecond: 0.7820},
		{resolution: "q3-pro-1080p", cnyPerSecond: 0.9380},
		{resolution: "q3-mix-720p", cnyPerSecond: 0.7820},
		{resolution: "q3-mix-1080p", cnyPerSecond: 0.9380},
		{resolution: "q3-ref-offpeak-540p", cnyPerSecond: 0.1570},
		{resolution: "q3-ref-offpeak-720p", cnyPerSecond: 0.3130},
		{resolution: "q3-ref-offpeak-1080p", cnyPerSecond: 0.3910},
		{resolution: "q3-pro-offpeak-540p", cnyPerSecond: 0.1570},
		{resolution: "q3-pro-offpeak-720p", cnyPerSecond: 0.3910},
		{resolution: "q3-pro-offpeak-1080p", cnyPerSecond: 0.4690},
	},
	// Vidu Q2 (apimart viduq2). Rates mirror Vidu Q3 turbo/standard tiers —
	// operator should verify against the actual Vidu Q2 price list.
	"vidu-q2": {
		{resolution: "turbo-540p", cnyPerSecond: 0.2500},
		{resolution: "turbo-720p", cnyPerSecond: 0.3750},
		{resolution: "turbo-1080p", cnyPerSecond: 0.5000},
		{resolution: "q3-720p", cnyPerSecond: 0.9375},
		{resolution: "q3-1080p", cnyPerSecond: 1.0000},
	},
	// kling motion-control: APIMart retail price × 7.3 × 1.2 (USD → CNY).
	// No resolution param upstream — `mode` (std|pro) is what differs in price.
	// We reuse the `resolution` slot to carry std/pro so spec_key follows
	// `video:{std|pro}:{duration}s` (consumed by extractKlingMotionModeFromSpecKey
	// in apps/hono-api/.../task.kling-motion-control.ts).
	//
	// API: POST /v1/videos/generations with model=kling-v{2-6,3}-motion-control.
	// Required upstream fields: image_url, video_url, character_orientation
	// (image|video), mode (std|pro). Duration: image-anchored 3-10s,
	// video-anchored 3-30s.
	//
	// Retail USD/s (after 20% markup):
	//   v2.6 std=$0.0714 pro=$0.1143   → CNY/s std=0.6254 pro=1.0013
	//   v3   std=$0.1286 pro=$0.1714   → CNY/s std=1.1266 pro=1.5014
	"kling-v2-6-motion-control": {
		{resolution: "std", cnyPerSecond: 0.6254},
		{resolution: "pro", cnyPerSecond: 1.0013},
	},
	"kling-v2-6-motion-control-apimart": {
		{resolution: "std", cnyPerSecond: 0.6254},
		{resolution: "pro", cnyPerSecond: 1.0013},
	},
	"kling-v3-motion-control": {
		{resolution: "std", cnyPerSecond: 1.1266},
		{resolution: "pro", cnyPerSecond: 1.5014},
	},
	"kling-v3-motion-control-apimart": {
		{resolution: "std", cnyPerSecond: 1.1266},
		{resolution: "pro", cnyPerSecond: 1.5014},
	},
	"sora2": {
		{resolution: "standard", cnyPerSecond: 0.5},
		{resolution: "pro", cnyPerSecond: 1.875},
	},
}

var (
	modelSupportEndpointTypes = make(map[string][]constant.EndpointType)
	modelSupportEndpointsLock = sync.RWMutex{}
)

func GetPricing() []Pricing {
	if time.Since(lastGetPricingTime) > time.Minute*1 || len(pricingMap) == 0 {
		updatePricingLock.Lock()
		defer updatePricingLock.Unlock()
		// Double check after acquiring the lock
		if time.Since(lastGetPricingTime) > time.Minute*1 || len(pricingMap) == 0 {
			modelSupportEndpointsLock.Lock()
			defer modelSupportEndpointsLock.Unlock()
			updatePricing()
		}
	}
	return pricingMap
}

// GetVendors 返回当前定价接口使用到的供应商信息
func GetVendors() []PricingVendor {
	if time.Since(lastGetPricingTime) > time.Minute*1 || len(pricingMap) == 0 {
		// 保证先刷新一次
		GetPricing()
	}
	return vendorsList
}

func GetModelSupportEndpointTypes(model string) []constant.EndpointType {
	model = CanonicalModelKey(model)
	if model == "" {
		return make([]constant.EndpointType, 0)
	}
	modelSupportEndpointsLock.RLock()
	defer modelSupportEndpointsLock.RUnlock()
	if endpoints, ok := modelSupportEndpointTypes[model]; ok {
		return endpoints
	}
	return make([]constant.EndpointType, 0)
}

func formatUSD(value float64) string {
	return fmt.Sprintf("$%.2f", value)
}

func formatCNY(value float64) string {
	return fmt.Sprintf("¥%.6f", value)
}

func imageSpecKey(aspectRatio string, resolution string, quality string) string {
	normalizedAspect := strings.ReplaceAll(strings.TrimSpace(strings.ToLower(aspectRatio)), ":", "_")
	normalizedResolution := strings.TrimSpace(strings.ToLower(resolution))
	normalizedQuality := strings.TrimSpace(strings.ToLower(quality))
	return fmt.Sprintf("image:%s:%s:%s", normalizedAspect, normalizedResolution, normalizedQuality)
}

func apimartUSDToPremiumCNY(value float64) float64 {
	return value
}

func fixedImagePricingRules(modelName string) []fixedImagePricingRule {
	if constant.IsToAPISPricedImage(modelName) {
		qualities := []string{""}
		if constant.IsToAPISImage25VIP(modelName) {
			qualities = []string{"low", "medium", "high", "xhigh", "max"}
		}
		var rules []fixedImagePricingRule
		for _, quality := range qualities {
			for _, resolution := range []string{"1k", "2k", "4k"} {
				price, _ := constant.ToAPISImagePriceCNY(modelName, quality, resolution)
				specKey := "image:" + resolution
				if quality != "" {
					specKey += ":" + quality
				}
				rules = append(rules, fixedImagePricingRule{specKey: specKey, resolution: resolution, quality: quality, cnyPrice: price})
			}
		}
		return rules
	}
	switch CanonicalModelKey(modelName) {
	case "gemini-2.5-flash-image-preview":
		return []fixedImagePricingRule{
			{specKey: "image:1k", resolution: "1k", cnyPrice: 0.2},
		}
	case "gemini-3-pro-image-preview":
		return []fixedImagePricingRule{
			{specKey: "image:1k", resolution: "1k", cnyPrice: 0.4},
			{specKey: "image:2k", resolution: "2k", cnyPrice: 0.6},
			{specKey: "image:4k", resolution: "4k", cnyPrice: 0.8},
		}
	case "gemini-3.1-flash-image-preview":
		return []fixedImagePricingRule{
			{specKey: "image:0.5k", resolution: "0.5k", cnyPrice: 0.3},
			{specKey: "image:1k", resolution: "1k", cnyPrice: 0.3},
			{specKey: "image:2k", resolution: "2k", cnyPrice: 0.4},
			{specKey: "image:4k", resolution: "4k", cnyPrice: 0.5},
		}
	case "gpt-image-2.5", "gpt-image-2", "gpt-image-2-vip", "gpt-image-2.5-flare", "gpt-image-2.5-sunburst",
		"gpt-image-2.6-flare", "gpt-image-2.6-sunburst":
		return []fixedImagePricingRule{
			{specKey: "image:1k", resolution: "1k", cnyPrice: 0.2},
			{specKey: "image:2k", resolution: "2k", cnyPrice: 0.3},
			{specKey: "image:4k", resolution: "4k", cnyPrice: 0.4},
		}
	case "gpt-image-2-official", "gemini-3-pro-image-preview-official":
		return []fixedImagePricingRule{
			{specKey: "image:1k", resolution: "1k", cnyPrice: 0.4},
			{specKey: "image:2k", resolution: "2k", cnyPrice: 0.6},
			{specKey: "image:4k", resolution: "4k", cnyPrice: 0.8},
		}
	default:
		return nil
	}
}

func fixedImageRuleCNY(rule fixedImagePricingRule) float64 {
	if rule.cnyPrice > 0 {
		return rule.cnyPrice
	}
	return apimartUSDToPremiumCNY(rule.apimartCurrentUSD)
}

func fixedImageBasePriceCNY(modelName string) (float64, bool) {
	rules := fixedImagePricingRules(modelName)
	if len(rules) == 0 {
		return 0, false
	}
	minPrice := math.Inf(1)
	for _, rule := range rules {
		priceCNY := fixedImageRuleCNY(rule)
		if priceCNY > 0 && priceCNY < minPrice {
			minPrice = priceCNY
		}
	}
	if !math.IsInf(minPrice, 1) {
		return minPrice, true
	}
	return 0, false
}

func parsePositiveIntValue(value any) (int, bool) {
	switch typed := value.(type) {
	case float64:
		if typed > 0 && math.Trunc(typed) == typed {
			return int(typed), true
		}
	case int:
		if typed > 0 {
			return typed, true
		}
	case int64:
		if typed > 0 {
			return int(typed), true
		}
	}
	return 0, false
}

func extractDurationOptions(meta *Model) []int {
	if meta == nil || strings.TrimSpace(meta.ParamsDef) == "" {
		return nil
	}
	var raw []map[string]any
	if err := json.Unmarshal([]byte(meta.ParamsDef), &raw); err != nil {
		return nil
	}
	for _, item := range raw {
		key, _ := item["key"].(string)
		if key != "duration" {
			continue
		}
		if options, ok := item["options"].([]any); ok && len(options) > 0 {
			out := make([]int, 0, len(options))
			seen := make(map[int]struct{}, len(options))
			for _, option := range options {
				var v int
				var parsed bool
				if record, ok := option.(map[string]any); ok {
					if rawVal, exists := record["value"]; exists {
						v, parsed = parsePositiveIntValue(rawVal)
					}
				} else {
					v, parsed = parsePositiveIntValue(option)
				}
				if parsed {
					if _, dup := seen[v]; !dup {
						seen[v] = struct{}{}
						out = append(out, v)
					}
				}
			}
			if len(out) > 0 {
				return out
			}
		}
		minVal, hasMin := parsePositiveIntValue(item["min"])
		maxVal, hasMax := parsePositiveIntValue(item["max"])
		if hasMin && hasMax {
			if minVal < 1 {
				minVal = 1
			}
			if maxVal > 60 {
				maxVal = 60
			}
			if minVal > maxVal {
				return nil
			}
			stepVal, hasStep := parsePositiveIntValue(item["step"])
			if !hasStep || stepVal <= 0 {
				stepVal = 1
			}
			out := make([]int, 0, (maxVal-minVal)/stepVal+1)
			for d := minVal; d <= maxVal; d += stepVal {
				out = append(out, d)
			}
			if len(out) > 0 {
				return out
			}
		}
	}
	return nil
}

func extractDynamicLinearVideoPricingRules(modelName string, meta *Model) []linearVideoPricingRule {
	if meta == nil || !strings.EqualFold(strings.TrimSpace(meta.Kind), "video") || strings.TrimSpace(meta.ParamsDef) == "" {
		return nil
	}
	var raw []map[string]any
	if err := json.Unmarshal([]byte(meta.ParamsDef), &raw); err != nil {
		return nil
	}

	var billingMeta map[string]any
	var resolutions []string
	seenRes := make(map[string]struct{})
	addRes := func(r string) {
		normalized := strings.ToLower(strings.TrimSpace(r))
		if normalized == "" {
			return
		}
		if _, exists := seenRes[normalized]; exists {
			return
		}
		seenRes[normalized] = struct{}{}
		resolutions = append(resolutions, normalized)
	}

	for _, item := range raw {
		key := strings.ToLower(strings.TrimSpace(fmt.Sprint(item["key"])))
		switch key {
		case "billing":
			if md, ok := item["metadata"].(map[string]any); ok {
				billingMeta = md
			}
		case "resolution":
			if options, ok := item["options"].([]any); ok {
				for _, opt := range options {
					switch typed := opt.(type) {
					case string:
						addRes(typed)
					case map[string]any:
						if v, ok := typed["value"].(string); ok {
							addRes(v)
						}
					}
				}
			}
		}
	}

	if billingMeta == nil {
		return nil
	}
	billingMode := strings.ToLower(strings.TrimSpace(fmt.Sprint(billingMeta["billingMode"])))
	if billingMode == "" || billingMode == "<nil>" {
		billingMode = strings.ToLower(strings.TrimSpace(fmt.Sprint(billingMeta["billing_mode"])))
	}
	if billingMode != "linear_by_duration_and_resolution" && billingMode != "per_second" {
		return nil
	}

	liveModelPrice, hasLiveModelPrice := findCanonicalModelPrice(modelName)
	rateByRes := make(map[string]float64)
	if rawMap, ok := billingMeta["cnyPerSecondByResolution"].(map[string]any); ok {
		for resKey, rawRate := range rawMap {
			res := strings.ToLower(strings.TrimSpace(resKey))
			if res == "" {
				continue
			}
			if rate, ok := rawRate.(float64); ok && rate > 0 {
				rateByRes[res] = rate
			}
		}
	}

	orderedRes := make([]string, 0, len(resolutions)+len(rateByRes))
	added := make(map[string]struct{})
	for _, r := range resolutions {
		if _, ok := rateByRes[r]; ok || (len(rateByRes) == 0 && hasLiveModelPrice && liveModelPrice > 0) {
			orderedRes = append(orderedRes, r)
			added[r] = struct{}{}
		}
	}
	extraRes := make([]string, 0, len(rateByRes))
	for r := range rateByRes {
		if _, ok := added[r]; !ok {
			extraRes = append(extraRes, r)
		}
	}
	sort.Strings(extraRes)
	orderedRes = append(orderedRes, extraRes...)

	if len(orderedRes) == 0 {
		return nil
	}

	rules := make([]linearVideoPricingRule, 0, len(orderedRes))
	for _, res := range orderedRes {
		rate := rateByRes[res]
		// For single-resolution linear video models (e.g. magi-2) or when no per-resolution
		// table is provided, prefer live options.ModelPrice so admin price updates apply automatically.
		if hasLiveModelPrice && liveModelPrice > 0 && (len(orderedRes) == 1 || rate <= 0) {
			rate = liveModelPrice
		}
		if rate <= 0 {
			continue
		}
		rules = append(rules, linearVideoPricingRule{
			resolution:   res,
			cnyPerSecond: rate,
		})
	}
	return rules
}

func resolveLinearVideoPricingRules(modelName string, meta *Model) ([]linearVideoPricingRule, []int) {
	canonical := CanonicalModelKey(modelName)
	if canonical == "magi-2" {
		rate := DefaultMagi2PricePerSecondCNY
		if livePrice, ok := findCanonicalModelPrice(modelName); ok && livePrice > 0 {
			rate = livePrice
		}
		durations := extractDurationOptions(meta)
		if len(durations) == 0 {
			durations = make([]int, 0, 27)
			for d := 4; d <= 30; d++ {
				durations = append(durations, d)
			}
		}
		return []linearVideoPricingRule{{resolution: "1080p", cnyPerSecond: rate}}, durations
	}

	if rules, ok := linearVideoPricingRules[canonical]; ok && len(rules) > 0 {
		durations := extractDurationOptions(meta)
		if len(durations) == 0 {
			durations = []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15}
		}
		return rules, durations
	}

	if dynamicRules := extractDynamicLinearVideoPricingRules(modelName, meta); len(dynamicRules) > 0 {
		durations := extractDurationOptions(meta)
		if len(durations) == 0 {
			durations = []int{4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15}
		}
		return dynamicRules, durations
	}

	return nil, nil
}

func buildParamPricing(modelName string, meta *Model) *ParamPricing {
	imageRules := fixedImagePricingRules(modelName)
	if len(imageRules) > 0 {
		results := make([]ParamPricingResult, 0, len(imageRules))
		for _, rule := range imageRules {
			priceCNY := fixedImageRuleCNY(rule)
			specKey := strings.TrimSpace(rule.specKey)
			if specKey == "" {
				specKey = imageSpecKey(rule.aspectRatio, rule.resolution, rule.quality)
			}
			results = append(results, ParamPricingResult{
				SpecKey:         specKey,
				Resolution:      strings.TrimSpace(strings.ToLower(rule.resolution)),
				Quality:         rule.quality,
				PriceCNY:        priceCNY,
				PriceDisplayCNY: formatCNY(priceCNY),
			})
		}
		return &ParamPricing{
			Currency:    "CNY",
			BillingMode: "fixed_by_image_spec",
			Formula:     "price_cny = Tanva RMB model price",
			Results:     results,
		}
	}

	rules, durations := resolveLinearVideoPricingRules(modelName, meta)
	if len(rules) == 0 {
		return nil
	}
	results := make([]ParamPricingResult, 0, len(durations)*len(rules))
	unitPrices := make([]ParamPricingUnitPrice, 0, len(rules))
	formulaLines := make([]string, 0, len(rules))
	for _, rule := range rules {
		unitPrices = append(unitPrices, ParamPricingUnitPrice{
			Resolution:   rule.resolution,
			CnyPerSecond: rule.cnyPerSecond,
		})
		formulaLines = append(formulaLines, fmt.Sprintf("%s: price_cny = duration_seconds * %.2f", rule.resolution, rule.cnyPerSecond))
		for _, duration := range durations {
			priceCNY := rule.cnyPerSecond * float64(duration)
			results = append(results, ParamPricingResult{
				SpecKey:         fmt.Sprintf("video:%s:%ds", rule.resolution, duration),
				DurationSeconds: duration,
				Resolution:      rule.resolution,
				PriceCNY:        priceCNY,
				PriceDisplayCNY: formatCNY(priceCNY),
			})
		}
	}
	return &ParamPricing{
		Currency:    "CNY",
		BillingMode: "linear_by_duration_and_resolution",
		Formula:     strings.Join(formulaLines, "; "),
		UnitPrices:  unitPrices,
		Results:     results,
	}
}

func updatePricing() {
	//modelRatios := common.GetModelRatios()
	enableAbilities, err := GetAllEnableAbilityWithChannels()
	if err != nil {
		common.SysLog(fmt.Sprintf("GetAllEnableAbilityWithChannels error: %v", err))
		return
	}
	enableAbilities, err = filterUnpricedContractAbilities(enableAbilities)
	if err != nil {
		common.SysLog(fmt.Sprintf("channel text pricing error: %v", err))
		return
	}
	channelQuotes, legacyTextModels, err := channelTextQuotes(enableAbilities)
	if err != nil {
		common.SysLog(fmt.Sprintf("channel text pricing error: %v", err))
		return
	}
	// 预加载模型元数据与供应商一次，避免循环查询
	var allMeta []Model
	_ = DB.Find(&allMeta).Error
	metaMap := make(map[string]*Model)
	prefixList := make([]*Model, 0)
	suffixList := make([]*Model, 0)
	containsList := make([]*Model, 0)
	for i := range allMeta {
		m := &allMeta[i]
		if m.NameRule == NameRuleExact {
			metaMap[m.ModelName] = m
		} else {
			switch m.NameRule {
			case NameRulePrefix:
				prefixList = append(prefixList, m)
			case NameRuleSuffix:
				suffixList = append(suffixList, m)
			case NameRuleContains:
				containsList = append(containsList, m)
			}
		}
	}

	// 将非精确规则模型匹配到 metaMap
	for _, m := range prefixList {
		for _, pricingModel := range enableAbilities {
			if strings.HasPrefix(pricingModel.Model, m.ModelName) {
				if _, exists := metaMap[pricingModel.Model]; !exists {
					metaMap[pricingModel.Model] = m
				}
			}
		}
	}
	for _, m := range suffixList {
		for _, pricingModel := range enableAbilities {
			if strings.HasSuffix(pricingModel.Model, m.ModelName) {
				if _, exists := metaMap[pricingModel.Model]; !exists {
					metaMap[pricingModel.Model] = m
				}
			}
		}
	}
	for _, m := range containsList {
		for _, pricingModel := range enableAbilities {
			if strings.Contains(pricingModel.Model, m.ModelName) {
				if _, exists := metaMap[pricingModel.Model]; !exists {
					metaMap[pricingModel.Model] = m
				}
			}
		}
	}

	// 预加载供应商
	var vendors []Vendor
	_ = DB.Find(&vendors).Error
	vendorMap := make(map[int]*Vendor)
	for i := range vendors {
		vendorMap[vendors[i].Id] = &vendors[i]
	}

	// 初始化默认供应商映射
	initDefaultVendorMapping(metaMap, vendorMap, enableAbilities)

	// 构建对前端友好的供应商列表
	vendorsList = make([]PricingVendor, 0, len(vendorMap))
	for _, v := range vendorMap {
		vendorsList = append(vendorsList, PricingVendor{
			ID:          v.Id,
			Name:        v.Name,
			Description: v.Description,
			Icon:        v.Icon,
		})
	}

	modelGroupsMap := make(map[string]*types.Set[string])
	canonicalDisplayName := make(map[string]string)
	canonicalMetaMap := make(map[string]*Model)

	// Pre-bucket every loaded model row by its lowercase canonical name so we can
	// deduplicate case variants across channels/abilities and pick an enabled
	// candidate even when an ability points at a disabled/alias name.
	metaByCanonical := make(map[string][]*Model)
	for name, m := range metaMap {
		if m == nil {
			continue
		}
		canonical := CanonicalModelKey(name)
		if canonical == "" {
			continue
		}
		dedupeKey := strings.ToLower(canonical)
		metaByCanonical[dedupeKey] = append(metaByCanonical[dedupeKey], m)
	}
	pickCanonicalMeta := func(dedupeKey, canonical, abilityModel string) *Model {
		candidates := metaByCanonical[dedupeKey]
		if len(candidates) == 0 {
			if m, ok := metaMap[abilityModel]; ok {
				return m
			}
			return nil
		}
		// Priority order (deterministic across map iteration order):
		//   1) enabled row whose model_name == dedupeKey (exact lowercase canonical)
		//   2) enabled row whose model_name == canonical (exact case)
		//   3) enabled row whose model_name matches canonical (case-insensitive)
		//   4) enabled row whose model_name matches ability.Model
		//   5) any enabled row collapsing to this canonical
		//   6) disabled fallback whose model_name matches canonical
		//   7) any row collapsing to this canonical
		var (
			enabledLower   *Model
			enabledExact   *Model
			enabledFold    *Model
			enabledAbility *Model
			enabledAny     *Model
			disabledExact  *Model
			disabledAny    *Model
		)
		for _, m := range candidates {
			if m.Status == 1 {
				if enabledAny == nil {
					enabledAny = m
				}
				if m.ModelName == dedupeKey && enabledLower == nil {
					enabledLower = m
				}
				if m.ModelName == canonical && enabledExact == nil {
					enabledExact = m
				}
				if strings.EqualFold(m.ModelName, canonical) && enabledFold == nil {
					enabledFold = m
				}
				if strings.EqualFold(m.ModelName, abilityModel) && enabledAbility == nil {
					enabledAbility = m
				}
			} else {
				if disabledAny == nil {
					disabledAny = m
				}
				if strings.EqualFold(m.ModelName, canonical) && disabledExact == nil {
					disabledExact = m
				}
			}
		}
		switch {
		case enabledLower != nil:
			return enabledLower
		case enabledExact != nil:
			return enabledExact
		case enabledFold != nil:
			return enabledFold
		case enabledAbility != nil:
			return enabledAbility
		case enabledAny != nil:
			return enabledAny
		case disabledExact != nil:
			return disabledExact
		default:
			return disabledAny
		}
	}

	for _, ability := range enableAbilities {
		canonicalModel := CanonicalModelKey(ability.Model)
		if canonicalModel == "" {
			continue
		}
		dedupeKey := strings.ToLower(canonicalModel)
		groups, ok := modelGroupsMap[dedupeKey]
		if !ok {
			groups = types.NewSet[string]()
			modelGroupsMap[dedupeKey] = groups
			canonicalDisplayName[dedupeKey] = canonicalModel
		} else if canonicalModel == dedupeKey && canonicalDisplayName[dedupeKey] != dedupeKey {
			// Prefer canonical lowercase casing when mixed-case duplicates exist across channels.
			canonicalDisplayName[dedupeKey] = canonicalModel
		}
		groups.Add(ability.Group)
		if _, exists := canonicalMetaMap[dedupeKey]; !exists {
			if meta := pickCanonicalMeta(dedupeKey, canonicalModel, ability.Model); meta != nil {
				canonicalMetaMap[dedupeKey] = meta
				if metaCanonical := CanonicalModelKey(meta.ModelName); metaCanonical != "" && strings.EqualFold(metaCanonical, dedupeKey) {
					canonicalDisplayName[dedupeKey] = metaCanonical
				}
			}
		}
	}

	//这里使用切片而不是Set，因为一个模型可能支持多个端点类型，并且第一个端点是优先使用端点
	modelSupportEndpointsStr := make(map[string][]string)

	// 先根据已有能力填充原生端点
	for _, ability := range enableAbilities {
		canonicalModel := CanonicalModelKey(ability.Model)
		if canonicalModel == "" {
			continue
		}
		dedupeKey := strings.ToLower(canonicalModel)
		displayModel := canonicalDisplayName[dedupeKey]
		if displayModel == "" {
			displayModel = canonicalModel
		}
		endpoints := modelSupportEndpointsStr[displayModel]
		channelTypes := common.GetEndpointTypesByChannelType(ability.ChannelType, displayModel)
		for _, channelType := range channelTypes {
			if !common.StringsContains(endpoints, string(channelType)) {
				endpoints = append(endpoints, string(channelType))
			}
		}
		modelSupportEndpointsStr[displayModel] = endpoints
	}

	// 再补充模型自定义端点：若配置有效则替换默认端点，不做合并
	for dedupeKey, meta := range canonicalMetaMap {
		displayModel := canonicalDisplayName[dedupeKey]
		if displayModel == "" {
			displayModel = CanonicalModelKey(meta.ModelName)
		}
		if strings.TrimSpace(meta.Endpoints) == "" {
			continue
		}
		var raw map[string]interface{}
		if err := json.Unmarshal([]byte(meta.Endpoints), &raw); err == nil {
			endpoints := make([]string, 0, len(raw))
			for k, v := range raw {
				switch v.(type) {
				case string, map[string]interface{}:
					if !common.StringsContains(endpoints, k) {
						endpoints = append(endpoints, k)
					}
				}
			}
			if len(endpoints) > 0 {
				modelSupportEndpointsStr[displayModel] = endpoints
			}
		}
	}

	modelSupportEndpointTypes = make(map[string][]constant.EndpointType)
	for model, endpoints := range modelSupportEndpointsStr {
		supportedEndpoints := make([]constant.EndpointType, 0)
		for _, endpointStr := range endpoints {
			endpointType := constant.EndpointType(endpointStr)
			supportedEndpoints = append(supportedEndpoints, endpointType)
		}
		modelSupportEndpointTypes[model] = supportedEndpoints
	}

	// 构建全局 supportedEndpointMap（默认 + 自定义覆盖）
	supportedEndpointMap = make(map[string]common.EndpointInfo)
	// 1. 默认端点
	for _, endpoints := range modelSupportEndpointTypes {
		for _, et := range endpoints {
			if info, ok := common.GetDefaultEndpointInfo(et); ok {
				if _, exists := supportedEndpointMap[string(et)]; !exists {
					supportedEndpointMap[string(et)] = info
				}
			}
		}
	}
	// 2. 自定义端点（models 表）覆盖默认
	for _, meta := range canonicalMetaMap {
		if strings.TrimSpace(meta.Endpoints) == "" {
			continue
		}
		var raw map[string]interface{}
		if err := json.Unmarshal([]byte(meta.Endpoints), &raw); err == nil {
			for k, v := range raw {
				switch val := v.(type) {
				case string:
					supportedEndpointMap[k] = common.EndpointInfo{Path: val, Method: "POST"}
				case map[string]interface{}:
					ep := common.EndpointInfo{Method: "POST"}
					if p, ok := val["path"].(string); ok {
						ep.Path = p
					}
					if m, ok := val["method"].(string); ok {
						ep.Method = strings.ToUpper(m)
					}
					supportedEndpointMap[k] = ep
				default:
					// ignore unsupported types
				}
			}
		}
	}

	pricingMap = make([]Pricing, 0)
	for dedupeKey, groups := range modelGroupsMap {
		model := canonicalDisplayName[dedupeKey]
		if model == "" {
			model = dedupeKey
		}
		pricing := Pricing{
			ModelName:              model,
			EnableGroup:            groups.Items(),
			SupportedEndpointTypes: modelSupportEndpointTypes[model],
		}

		// 补充模型元数据（描述、标签、供应商、状态）
		if meta, ok := canonicalMetaMap[dedupeKey]; ok {
			// 若模型被禁用(status!=1)，则直接跳过，不返回给前端
			if meta.Status != 1 {
				continue
			}
			pricing.Description = meta.Description
			pricing.ModelKind = meta.Kind
			pricing.Icon = meta.Icon
			pricing.Tags = meta.Tags
			pricing.VendorID = meta.VendorID
			pricing.ParamPricing = buildParamPricing(model, meta)
		}
		if pricing.ParamPricing == nil {
			pricing.ParamPricing = buildParamPricing(model, nil)
		}
		modelPrice, findPrice := fixedImageBasePriceCNY(model)
		if !findPrice {
			modelPrice, findPrice = findCanonicalModelPrice(model)
		}
		if findPrice {
			pricing.ModelPrice = modelPrice
			pricing.QuotaType = 1
		} else {
			modelRatio, completionRatio := findCanonicalModelRatio(model)
			pricing.ModelRatio = modelRatio
			pricing.CompletionRatio = completionRatio
			pricing.QuotaType = 0
		}
		if cacheRatio, ok := findCanonicalCacheRatio(model); ok {
			pricing.CacheRatio = &cacheRatio
		}
		if createCacheRatio, ok := findCanonicalCreateCacheRatio(model); ok {
			pricing.CreateCacheRatio = &createCacheRatio
		}
		if imageRatio, ok := findCanonicalImageRatio(model); ok {
			pricing.ImageRatio = &imageRatio
		}
		if audioRatio, ok := findCanonicalAudioRatio(model); ok {
			pricing.AudioRatio = &audioRatio
		}
		if audioCompletionRatio, ok := findCanonicalAudioCompletionRatio(model); ok {
			pricing.AudioCompletionRatio = &audioCompletionRatio
		}
		if pricing.ModelKind == "chat" {
			pricing.ChannelTextPrices = channelQuotes[model]
			applyExclusiveChannelTextQuote(&pricing, pricing.ChannelTextPrices, legacyTextModels[model])
		}
		pricingMap = append(pricingMap, pricing)
	}

	// 防止大更新后数据不通用
	if len(pricingMap) > 0 {
		pricingMap[0].PricingVersion = "5a90f2b86c08bd983a9a2e6d66c255f4eaef9c4bc934386d2b6ae84ef0ff1f1f"
	}

	// 刷新缓存映射，供高并发快速查询
	modelEnableGroupsLock.Lock()
	modelEnableGroups = make(map[string][]string)
	modelQuotaTypeMap = make(map[string]int)
	modelKindMap = make(map[string]string)
	for _, p := range pricingMap {
		modelEnableGroups[p.ModelName] = p.EnableGroup
		modelQuotaTypeMap[p.ModelName] = p.QuotaType
	}
	for i := range allMeta {
		m := &allMeta[i]
		if m.Kind != "" {
			modelKindMap[m.ModelName] = m.Kind
		}
	}
	modelEnableGroupsLock.Unlock()

	lastGetPricingTime = time.Now()
}

// GetSupportedEndpointMap 返回全局端点到路径的映射
func GetSupportedEndpointMap() map[string]common.EndpointInfo {
	return supportedEndpointMap
}

func findCanonicalModelPrice(model string) (float64, bool) {
	for _, candidate := range RoutingModelCandidates(model) {
		if value, ok := ratio_setting.GetModelPrice(candidate, false); ok {
			return value, true
		}
	}
	return 0, false
}

func findCanonicalModelRatio(model string) (float64, float64) {
	for _, candidate := range RoutingModelCandidates(model) {
		if ratio, _, _ := ratio_setting.GetModelRatio(candidate); ratio != 0 {
			return ratio, ratio_setting.GetCompletionRatio(candidate)
		}
	}
	return 0, 0
}

func findCanonicalCacheRatio(model string) (float64, bool) {
	for _, candidate := range RoutingModelCandidates(model) {
		if value, ok := ratio_setting.GetCacheRatio(candidate); ok {
			return value, true
		}
	}
	return 0, false
}

func findCanonicalCreateCacheRatio(model string) (float64, bool) {
	for _, candidate := range RoutingModelCandidates(model) {
		if value, ok := ratio_setting.GetCreateCacheRatio(candidate); ok {
			return value, true
		}
	}
	return 0, false
}

func findCanonicalImageRatio(model string) (float64, bool) {
	for _, candidate := range RoutingModelCandidates(model) {
		if value, ok := ratio_setting.GetImageRatio(candidate); ok {
			return value, true
		}
	}
	return 0, false
}

func findCanonicalAudioRatio(model string) (float64, bool) {
	for _, candidate := range RoutingModelCandidates(model) {
		if ratio_setting.ContainsAudioRatio(candidate) {
			return ratio_setting.GetAudioRatio(candidate), true
		}
	}
	return 0, false
}

func findCanonicalAudioCompletionRatio(model string) (float64, bool) {
	for _, candidate := range RoutingModelCandidates(model) {
		if ratio_setting.ContainsAudioCompletionRatio(candidate) {
			return ratio_setting.GetAudioCompletionRatio(candidate), true
		}
	}
	return 0, false
}
