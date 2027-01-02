import React from 'react';
import { getFontStyle, TextFont } from '../../../util/fonts';

interface SecondaryNameTextProps {
    names: [string, string];
}

export const SecondaryNameText = React.forwardRef((props: SecondaryNameTextProps, ref: React.Ref<SVGGElement>) => {
    const { names } = props;
    const [zhName, enName] = names;

    if (zhName !== '' && enName !== '') {
        return (
            <g ref={ref}>
                <text fontSize="10" dy="-2" dominantBaseline="auto" {...getFontStyle(TextFont.zh)}>
                    {zhName}
                </text>
                <text fontSize="5.42" dy="2" dominantBaseline="hanging" {...getFontStyle(TextFont.en)}>
                    {enName}
                </text>
            </g>
        );
    }

    if (zhName !== '') {
        return (
            <g ref={ref}>
                <text fontSize="13.13" dominantBaseline="middle" {...getFontStyle(TextFont.zh)}>
                    {zhName}
                </text>
            </g>
        );
    }

    return (
        <g ref={ref}>
            <text fontSize="11" dy="-0.5" dominantBaseline="middle" {...getFontStyle(TextFont.en)}>
                {enName}
            </text>
        </g>
    );
});
