import { Text, VStack } from '@chakra-ui/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ConversionReport } from '../../util/archive-conversion';

/**
 * Presentational view of a ConversionReport (doc §3.3), shared by the RMP
 * "other tools" modal and the RMC archive import modal.
 */
/** Normalize report detail text into an i18n key, extracting dynamic values as params. */
const detailKey = (text: string): { key: string; params: Record<string, string> } => {
    const params: Record<string, string> = {};
    let index = 0;
    const normalized = text.replace(
        /\b(?:\d+(?:\.\d+)?|(?:stn|line|misc_node|img|segment)_[A-Za-z0-9_-]+)\b/g,
        match => {
            params[`p${index}`] = match;
            return `{{p${index++}}}`;
        }
    );
    const key = normalized
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 110);
    return { key, params };
};

export default function ConversionReportView({ report }: { report: ConversionReport }) {
    const { t } = useTranslation();
    const detail = (text: string) => {
        const { key, params } = detailKey(text);
        return t(`header.open.otherPlatform.detail.${key}`, { ...params, defaultValue: text });
    };
    const issues =
        report.warnings.length + report.dropped.length + report.approximated.length + report.unsupported.length;

    return (
        <VStack align="start" spacing={1} w="full" fontSize="xs">
            <Text w="full">{t('header.open.otherPlatform.reportCounts', { ...report.counts })}</Text>
            {report.timing && (
                <Text w="full">
                    {t('header.open.otherPlatform.reportTiming', {
                        target: report.timing.targetSeconds.toFixed(1),
                        actual: report.timing.actualSeconds.toFixed(1),
                        drift: report.timing.driftSeconds.toFixed(1),
                    })}
                </Text>
            )}
            {issues === 0 && (
                <Text w="full" color="gray.500">
                    {t('header.open.otherPlatform.reportNone')}
                </Text>
            )}
            {report.warnings.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportWarnings')}
                    </Text>
                    {report.warnings.map((item, index) => (
                        <Text key={`w${index}`} w="full" color="orange.500">
                            {detail(item.message)}
                        </Text>
                    ))}
                </>
            )}
            {report.dropped.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportDropped')}
                    </Text>
                    {report.dropped.map((item, index) => (
                        <Text key={`d${index}`} w="full" color="orange.500">
                            [{detail(item.reason)}] {item.ref ?? ''} {item.at !== undefined ? `@${item.at}` : ''}
                        </Text>
                    ))}
                </>
            )}
            {report.approximated.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportApproximated')}
                    </Text>
                    {report.approximated.map((item, index) => (
                        <Text key={`a${index}`} w="full" color="gray.500">
                            {detail(item.feature)}: {detail(item.strategy)}
                        </Text>
                    ))}
                </>
            )}
            {report.unsupported.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportUnsupported')}
                    </Text>
                    {report.unsupported.map((item, index) => (
                        <Text key={`u${index}`} w="full" color="gray.500">
                            {detail(item.feature)}: {detail(item.reason)}
                        </Text>
                    ))}
                </>
            )}
        </VStack>
    );
}
