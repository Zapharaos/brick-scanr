package utils

import (
	"time"

	"github.com/spf13/viper"
	"go.uber.org/zap"
)

var timeLocation *time.Location

func InitDate() {
	tz := viper.GetString("timezone")
	if tz != "" {
		loc, err := time.LoadLocation(tz)
		if err != nil {
			zap.L().Error("Failed to load timezone", zap.String("timezone", tz), zap.Error(err))
		}
		timeLocation = loc
		zap.L().Info("Timezone loaded", zap.String("timezone", tz))
	} else {
		zap.L().Warn("No timezone provided")
	}
}
