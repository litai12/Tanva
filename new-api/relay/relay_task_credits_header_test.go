package relay

import (
	"net/http/httptest"
	"testing"

	"github.com/QuantumNous/new-api/common"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/types"
	"github.com/gin-gonic/gin"
)

func TestEnsureTaskConsumedCreditsHeaderFallback(t *testing.T) {
	gin.SetMode(gin.TestMode)

	t.Run("derives_credits_from_quota_when_absent", func(t *testing.T) {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		// 4.20 RMB at QuotaPerUnit=500000 -> 2,100,000 quota -> 420 credits.
		info := &relaycommon.RelayInfo{
			PriceData: types.PriceData{
				Quota: int(4.20 * common.QuotaPerUnit),
			},
		}
		ensureTaskConsumedCreditsHeader(c, info)
		if got := c.Writer.Header().Get("X-NewApi-Consumed-Credits"); got != "420" {
			t.Fatalf("X-NewApi-Consumed-Credits = %q, want 420", got)
		}
	})

	t.Run("preserves_adaptor_explicit_header", func(t *testing.T) {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		c.Header("X-NewApi-Consumed-Credits", "1230")
		info := &relaycommon.RelayInfo{
			PriceData: types.PriceData{
				Quota: int(4.20 * common.QuotaPerUnit),
			},
		}
		ensureTaskConsumedCreditsHeader(c, info)
		if got := c.Writer.Header().Get("X-NewApi-Consumed-Credits"); got != "1230" {
			t.Fatalf("X-NewApi-Consumed-Credits = %q, want preserved 1230", got)
		}
	})

	t.Run("skips_free_or_zero_quota", func(t *testing.T) {
		for _, pd := range []types.PriceData{
			{FreeModel: true, Quota: int(1.0 * common.QuotaPerUnit)},
			{FreeModel: false, Quota: 0},
		} {
			rec := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(rec)
			ensureTaskConsumedCreditsHeader(c, &relaycommon.RelayInfo{PriceData: pd})
			if got := c.Writer.Header().Get("X-NewApi-Consumed-Credits"); got != "" {
				t.Fatalf("expected empty header for %+v, got %q", pd, got)
			}
		}
	})

	t.Run("clamps_tiny_positive_quota_to_at_least_1_credit", func(t *testing.T) {
		rec := httptest.NewRecorder()
		c, _ := gin.CreateTestContext(rec)
		ensureTaskConsumedCreditsHeader(c, &relaycommon.RelayInfo{
			PriceData: types.PriceData{Quota: 1},
		})
		if got := c.Writer.Header().Get("X-NewApi-Consumed-Credits"); got != "1" {
			t.Fatalf("X-NewApi-Consumed-Credits = %q, want 1", got)
		}
	})
}
